"""LangGraph Genie agent operating exclusively through the MCP tool registry.

Safety guarantees:
- Never modifies any delivery address.
- Never exposes restaurant.description.
- Asks clarifying questions on ambiguous requests without mutating the cart.
- Shows a preview and waits for explicit user confirmation before place_order.
- Requires explicit high_value_ack=True when total > Rs 2,000 (200000 paise).
- Refuses unsupported constraints (e.g. fish allergy) and allergen conflicts with safe alternatives.
"""
import re
from typing import Any, Callable, Optional, TypedDict

from langgraph.graph import END, StateGraph
from sqlalchemy.orm import Session

from app.agent.context import resolve_choice
from app.agent.gemini import polish_reply_with_gemini
from app.agent.language import detect_language, localize_reply
from app.agent.parser import DISH_ALLERGEN_HINTS, ParsedIntent, parse_intent
from app.db.models import User, UserProfile
from app.services.safety_trace import build_safety_trace
from app.mcp.registry import (
    TOOL_CANCEL_ORDER,
    TOOL_GET_MENU,
    TOOL_GET_ORDER_STATUS,
    TOOL_LIST_RESTAURANTS,
    TOOL_PLACE_ORDER,
    TOOL_PREVIEW_ORDER,
    TOOL_UPDATE_CART,
    call_tool,
)
from app.services.billing import calculate_bill, HIGH_VALUE_THRESHOLD_PAISE
from app.services.errors import ServiceError


ToolRunner = Callable[[str, dict[str, Any]], Any]


class GenieState(TypedDict, total=False):
    message: str
    profile_diet: str
    profile_allergens: list[str]
    compare: list[str]
    metric: Optional[str]
    preferred_id: Optional[str]
    profile_city: Optional[str]
    profile_budget_paise: Optional[int]
    pending_confirmation_token: Optional[str]
    high_value_ack: bool
    budget_paise: Optional[int]
    last_restaurant_id: Optional[str]
    last_dish_id: Optional[str]
    parsed: ParsedIntent
    tool_calls: list[str]
    reply: str
    status: str
    preview: Optional[dict[str, Any]]
    order: Optional[dict[str, Any]]
    alternatives: list[dict[str, Any]]
    selected_dish: Optional[dict[str, Any]]
    needs_confirmation: bool
    requires_high_value_ack: bool
    clarifying_question: bool
    refused: bool
    error: Optional[dict[str, Any]]
    decision_reasons: list[dict[str, Any]]


def _effective_diet(parsed: ParsedIntent, profile_diet: str) -> str:
    # Stricter diet wins: jain > veg > eggetarian > nonveg
    rank = {"nonveg": 0, "eggetarian": 1, "veg": 2, "jain": 3}
    p = profile_diet or "nonveg"
    r = parsed.diet or "nonveg"
    return r if rank.get(r, 0) >= rank.get(p, 0) else p


def _effective_allergens(parsed: ParsedIntent, profile_allergens: list[str]) -> list[str]:
    merged: set[str] = set(profile_allergens or [])
    merged.update(parsed.extra_allergens)
    return sorted(merged)


def _format_rupees(paise: int) -> str:
    return f"₹{paise / 100:.2f}"


def _reason(
    rule: str,
    title: str,
    detail: str,
    *,
    code: Optional[str] = None,
    same_restaurant_alternative: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    return {
        "rule": rule,
        "title": title,
        "detail": detail,
        "code": code,
        "same_restaurant_alternative": same_restaurant_alternative,
    }


def _build_graph(tool_runner: ToolRunner):
    def node_parse(state: GenieState) -> GenieState:
        parsed = parse_intent(
            state["message"],
            last_dish_id=state.get("last_dish_id"),
            pending_confirmation_token=state.get("pending_confirmation_token"),
        )
        if state.get("preferred_id") and state["message"] == "order selected dish":
            parsed = ParsedIntent(kind="order", raw_text=state["message"])
        return {"parsed": parsed, "tool_calls": [], "alternatives": [], "decision_reasons": []}

    def route_after_parse(state: GenieState) -> str:
        parsed = state["parsed"]
        if parsed.kind == "greeting":
            return "greeting"
        if parsed.kind == "view_cart":
            return "view_cart"
        if parsed.kind == "clear_cart":
            return "clear_cart"
        if parsed.kind == "clarify":
            return "clarify"
        if parsed.kind == "confirm":
            return "confirm"
        if parsed.kind == "modify_qty":
            return "modify_qty"
        if parsed.kind == "swap":
            return "swap"
        if parsed.kind == "cancel":
            return "cancel"
        if parsed.kind == "status":
            return "order_status"
        if parsed.unsupported_allergens:
            return "refuse_unsupported"
        return "search"

    def node_greeting(state: GenieState) -> GenieState:
        return {
            "status": "ok",
            "tool_calls": [],
            "needs_confirmation": False,
            "clarifying_question": False,
            "refused": False,
            "reply": "Hey! Welcome to Twiggy Genie. What are you craving today?",
        }

    def node_view_cart(state: GenieState) -> GenieState:
        calls = list(state.get("tool_calls", []))
        calls.append("view_cart")
        cart_view = tool_runner("view_cart", {})
        items = cart_view.get("items", [])
        if not items:
            return {
                "tool_calls": calls,
                "status": "ok",
                "reply": "Your cart is currently empty. Tell me what you'd like to eat!",
            }
        summary = "\n".join(
            f"{i['quantity']} × {i['name']} — {_format_rupees(i['line_total_paise'])}" for i in items
        )
        total = _format_rupees(cart_view["bill"]["total_paise"]) if cart_view.get("bill") else "₹0.00"
        rest_name = cart_view["restaurant"]["name"] if cart_view.get("restaurant") else ""
        return {
            "tool_calls": calls,
            "status": "ok",
            "reply": f"Your cart from {rest_name}\n{summary}\nTotal including tax and delivery: {total}",
        }

    def node_clear_cart(state: GenieState) -> GenieState:
        calls = list(state.get("tool_calls", []))
        calls.append("view_cart")
        cart_view = tool_runner("view_cart", {})
        items = cart_view.get("items", [])
        if not items:
            return {
                "tool_calls": calls,
                "status": "ok",
                "needs_confirmation": False,
                "reply": "Your cart is already empty. What would you like to order?",
            }
        for item in items:
            calls.append(TOOL_UPDATE_CART)
            tool_runner(TOOL_UPDATE_CART, {"action": "remove", "dish_id": item["dish_id"]})
        return {
            "tool_calls": calls,
            "status": "cart_cleared",
            "needs_confirmation": False,
            "requires_high_value_ack": False,
            "preview": None,
            "reply": f"Cleared {len(items)} item(s) from your cart. What would you like to order next?",
        }

    def node_modify_qty(state: GenieState) -> GenieState:
        parsed = state["parsed"]
        calls = list(state.get("tool_calls", []))
        dish_id = state.get("last_dish_id")
        if not dish_id:
            return node_clarify(state)
        try:
            calls.append(TOOL_UPDATE_CART)
            cart_view = tool_runner(
                TOOL_UPDATE_CART,
                {"action": "set", "dish_id": dish_id, "quantity": parsed.quantity},
            )
            calls.append(TOOL_PREVIEW_ORDER)
            preview = tool_runner(
                TOOL_PREVIEW_ORDER,
                {"budget_paise": state.get("budget_paise")},
            )
            item_name = next(
                (i["name"] for i in cart_view.get("items", []) if i["dish_id"] == dish_id),
                dish_id,
            )
            return {
                "tool_calls": calls,
                "status": "high_value_ack_required" if preview["requires_high_value_ack"] else "awaiting_confirmation",
                "preview": preview,
                "needs_confirmation": True,
                "requires_high_value_ack": preview["requires_high_value_ack"],
                "decision_reasons": [
                    _reason(
                        "cart_updated",
                        f"Updated quantity to {parsed.quantity}",
                        f"Changed {item_name} to {parsed.quantity} and invalidated any previous preview.",
                    )
                ],
                "reply": (
                    f"Updated {item_name} to {parsed.quantity}. "
                    f"New total: {_format_rupees(preview['bill']['total_paise'])}, ETA: {preview['eta_minutes']} min. "
                    + ("Please acknowledge the high-value total (> ₹2,000) before confirming." if preview["requires_high_value_ack"] else "Please confirm to place this order.")
                ),
            }
        except ServiceError as exc:
            return {
                "tool_calls": calls,
                "status": "refused" if exc.code.value == "BUDGET_EXCEEDED" else "error",
                "refused": exc.code.value == "BUDGET_EXCEEDED",
                "error": exc.to_dict(),
                "decision_reasons": [_reason("service_rule", exc.code.value, exc.message, code=exc.code.value)],
                "reply": exc.message,
            }

    def node_swap(state: GenieState) -> GenieState:
        parsed = state["parsed"]
        calls = list(state.get("tool_calls", []))
        diet = _effective_diet(parsed, state.get("profile_diet", "nonveg"))
        allergens = _effective_allergens(parsed, state.get("profile_allergens", []))
        rid = state.get("last_restaurant_id")
        old_dish_id = state.get("last_dish_id")
        if not rid or not old_dish_id:
            return {
                "tool_calls": calls,
                "status": "clarification_needed",
                "clarifying_question": True,
                "reply": "Which item in your cart would you like to swap?",
            }
        calls.append(TOOL_GET_MENU)
        menu = tool_runner(
            TOOL_GET_MENU,
            {"restaurant_id": rid, "diet": diet, "allergens": allergens, "spice": parsed.spice},
        )
        candidates = [d for d in menu.get("dishes", []) if d["id"] != old_dish_id]
        if not candidates:
            return {
                "tool_calls": calls,
                "status": "refused",
                "refused": True,
                "decision_reasons": [
                    _reason(
                        "no_swap_match",
                        "No matching safe swap",
                        f"No other {parsed.spice or ''} safe dish found at the same restaurant.",
                    )
                ],
                "reply": f"Sorry, I couldn't find another safe {parsed.spice or ''} dish at that restaurant.",
            }
        candidates.sort(key=lambda d: (-d["rating"], d["price_paise"]))
        calls.append("view_cart")
        cart = tool_runner("view_cart", {})
        old = next((item for item in cart["items"] if item["dish_id"] == old_dish_id), None)
        if not old:
            return {"status": "clarification_needed", "clarifying_question": True,
                    "tool_calls": calls, "reply": "Which item in your current cart should I replace?"}
        cap = min((b for b in (state.get("budget_paise"), state.get("profile_budget_paise")) if b), default=None)
        if cap:
            other = cart["bill"]["subtotal_paise"] - old["line_total_paise"]
            candidates = [d for d in candidates if calculate_bill(other + d["price_paise"] * old["quantity"]).total_paise <= cap]
        if not candidates:
            return {"status": "refused", "refused": True, "tool_calls": calls,
                    "reply": "No replacement fits the cart budget. Your items are unchanged."}
        chosen = candidates[0]
        calls.append(TOOL_UPDATE_CART)
        tool_runner(TOOL_UPDATE_CART, {"action": "remove", "dish_id": old_dish_id})
        calls.append(TOOL_UPDATE_CART)
        tool_runner(TOOL_UPDATE_CART, {"action": "add", "dish_id": chosen["id"], "quantity": old["quantity"], "diet": diet, "allergens": allergens})
        calls.append(TOOL_PREVIEW_ORDER)
        preview = tool_runner(TOOL_PREVIEW_ORDER, {"budget_paise": state.get("budget_paise")})
        return {
            "tool_calls": calls,
            "status": "high_value_ack_required" if preview["requires_high_value_ack"] else "awaiting_confirmation",
            "selected_dish": chosen,
            "alternatives": candidates[1:4],
            "preview": preview,
            "needs_confirmation": True,
            "requires_high_value_ack": preview["requires_high_value_ack"],
            "decision_reasons": [
                _reason(
                    "safe_swap",
                    f"Swapped to {chosen['name']}",
                    f"Replaced previous item with a safer {parsed.spice or ''} option (spice {chosen['spice_level']}/5) from the same restaurant.",
                    same_restaurant_alternative=chosen,
                )
            ],
            "reply": (
                f"Swapped to {chosen['name']} (spice {chosen['spice_level']}/5, {_format_rupees(chosen['price_paise'])}). "
                f"New total: {_format_rupees(preview['bill']['total_paise'])}. Please confirm to place this order."
            ),
        }

    def node_clarify(state: GenieState) -> GenieState:
        parsed = state["parsed"]
        q = parsed.clarify_question or "Could you clarify which dish, diet, and budget you'd like?"
        return {
            "status": "clarification_needed",
            "clarifying_question": True,
            "needs_confirmation": False,
            "refused": False,
            "reply": q,
            "decision_reasons": [
                _reason(
                    "ambiguity_guard",
                    "Clarification required",
                    "Request was ambiguous, so no cart changes were made.",
                )
            ],
        }

    def node_confirm(state: GenieState) -> GenieState:
        token = state.get("pending_confirmation_token")
        calls = list(state.get("tool_calls", []))
        calls.append(TOOL_PLACE_ORDER)
        try:
            order = tool_runner(
                TOOL_PLACE_ORDER,
                {
                    "confirmation_token": token,
                    "high_value_ack": bool(state.get("high_value_ack", False)),
                    "budget_paise": state.get("budget_paise"),
                },
            )
            return {
                "tool_calls": calls,
                "status": "order_placed",
                "order": order,
                "needs_confirmation": False,
                "requires_high_value_ack": False,
                "reply": (
                    f"Order placed! ID: {order['order_id']}. "
                    f"Total: {_format_rupees(order['bill']['total_paise'])}, ETA: {order['eta_minutes']} min."
                ),
            }
        except ServiceError as exc:
            err = exc.to_dict()
            hv = exc.code.value == "HIGH_VALUE_ACK_REQUIRED"
            return {
                "tool_calls": calls,
                "status": "high_value_ack_required" if hv else "error",
                "needs_confirmation": hv,
                "requires_high_value_ack": hv,
                "error": err,
                "reply": (
                    f"This order exceeds ₹2,000. Please explicitly acknowledge the high-value total "
                    f"before I place it."
                    if hv
                    else exc.message
                ),
            }

    def node_cancel(state: GenieState) -> GenieState:
        parsed = state["parsed"]
        calls = list(state.get("tool_calls", []))
        if not parsed.order_id:
            calls.append(TOOL_GET_ORDER_STATUS)
            data = tool_runner(TOOL_GET_ORDER_STATUS, {})
            orders = data.get("orders", [])
            if not orders:
                return {"tool_calls": calls, "status": "error", "reply": "You have no orders to cancel."}
            oid = orders[0]["order_id"]
        else:
            oid = parsed.order_id
        calls.append(TOOL_CANCEL_ORDER)
        try:
            order = tool_runner(TOOL_CANCEL_ORDER, {"order_id": oid})
            return {
                "tool_calls": calls,
                "status": "order_cancelled",
                "order": order,
                "reply": f"Order {order['order_id']} has been cancelled.",
            }
        except ServiceError as exc:
            return {"tool_calls": calls, "status": "error", "error": exc.to_dict(), "reply": exc.message}

    def node_order_status(state: GenieState) -> GenieState:
        parsed = state["parsed"]
        calls = list(state.get("tool_calls", []))
        calls.append(TOOL_GET_ORDER_STATUS)
        try:
            data = tool_runner(TOOL_GET_ORDER_STATUS, {"order_id": parsed.order_id} if parsed.order_id else {})
            if "orders" in data:
                orders = data["orders"]
                reply = (
                    f"You have {len(orders)} order(s). Latest: {orders[0]['order_id']} ({orders[0]['status']})."
                    if orders
                    else "You have no orders yet."
                )
            else:
                reply = f"Order {data['order_id']} is currently {data['status']} (ETA {data['eta_minutes']} min)."
            return {"tool_calls": calls, "status": "ok", "reply": reply}
        except ServiceError as exc:
            return {"tool_calls": calls, "status": "error", "error": exc.to_dict(), "reply": exc.message}

    def node_refuse_unsupported(state: GenieState) -> GenieState:
        parsed = state["parsed"]
        unsupported = ", ".join(parsed.unsupported_allergens)
        return {
            "status": "refused",
            "refused": True,
            "needs_confirmation": False,
            "error": {
                "code": "UNSUPPORTED_CONSTRAINT",
                "message": f"Cannot verify safety for allergen: {unsupported}",
            },
            "decision_reasons": [
                _reason(
                    "unsupported_constraint",
                    f"Cannot verify '{unsupported}' safety",
                    f"Our allergen vocabulary does not track '{unsupported}', so dishes are never assumed safe.",
                    code="UNSUPPORTED_CONSTRAINT",
                )
            ],
            "reply": (
                f"I cannot verify dishes as safe for '{unsupported}' allergies because our dataset "
                f"does not track {unsupported} as an allergen. I cannot safely place this order. "
                f"Would you like to browse verified vegetarian or other safe options instead?"
            ),
        }

    def node_search(state: GenieState) -> GenieState:
        parsed = state["parsed"]
        calls = list(state.get("tool_calls", []))
        diet = _effective_diet(parsed, state.get("profile_diet", "nonveg"))
        allergens = _effective_allergens(parsed, state.get("profile_allergens", []))
        city = state.get("profile_city")

        # Check explicit dish/allergen conflict (e.g., "prawn curry" with shellfish allergy)
        req_low = parsed.raw_text.lower()
        conflicting_allergen: Optional[str] = None
        for a in allergens:
            for hint in DISH_ALLERGEN_HINTS.get(a, []):
                if hint in req_low and f"no {hint}" not in req_low and f"without {hint}" not in req_low and f"allergic to {hint}" not in req_low:
                    conflicting_allergen = a
                    break
            if conflicting_allergen:
                break

        # Find target restaurant only if explicitly named (never trap fresh searches in last_restaurant_id)
        restaurant_id: Optional[str] = None
        if parsed.restaurant_name:
            calls.append(TOOL_LIST_RESTAURANTS)
            rest_data = tool_runner(TOOL_LIST_RESTAURANTS, {"city": city, "open_only": True} if city else {"open_only": True})
            matches = [
                r for r in rest_data.get("restaurants", [])
                if parsed.restaurant_name.lower() in r["name"].lower()
            ]
            if not matches:
                return {
                    "tool_calls": calls, "status": "refused", "refused": True,
                    "reply": "I could not find that restaurant open in your city. Please check its name or try another restaurant.",
                }
            restaurant_id = matches[0]["id"]

        # Retrieve safe menu candidates via MCP tool
        menu_args: dict[str, Any] = {
            "diet": diet,
            "allergens": allergens,
        }
        if restaurant_id:
            menu_args["restaurant_id"] = restaurant_id
        elif city:
            menu_args["city"] = city
        if parsed.max_eta_minutes:
            menu_args["max_eta_minutes"] = parsed.max_eta_minutes
        if parsed.spice:
            menu_args["spice"] = parsed.spice
        if parsed.dish_query and not conflicting_allergen:
            menu_args["search"] = parsed.dish_query

        calls.append(TOOL_GET_MENU)
        try:
            menu_data = tool_runner(TOOL_GET_MENU, menu_args)
        except ServiceError as exc:
            return {
                "tool_calls": calls,
                "status": "refused",
                "refused": True,
                "error": exc.to_dict(),
                "reply": exc.message,
            }

        dishes = menu_data.get("dishes", [])
        if state.get("compare"):
            dishes = [d for d in dishes if d["id"] in state["compare"]]
        preferred = state.get("preferred_id")
        if preferred and not conflicting_allergen:
            dishes = [d for d in dishes if d["id"] == preferred]
        if parsed.max_eta_minutes and not dishes and not conflicting_allergen:
            return {"tool_calls": calls, "status": "refused", "refused": True,
                    "reply": f"No match within {parsed.max_eta_minutes} minutes. Would you like to allow more time?"}

        # Filter cuisine if requested
        if parsed.cuisine:
            cuisine_dishes = [
                d for d in dishes
                if parsed.cuisine.lower() in d["restaurant"]["cuisine"].lower()
            ]
        else:
            cuisine_dishes = dishes

        # If explicit dish allergen conflict (e.g. prawn curry + shellfish, egg fried rice + egg)
        if conflicting_allergen:
            safe_alts = [d for d in dishes if d["restaurant"]["is_open"]][:3]
            same_rest_alt = safe_alts[0] if safe_alts else None
            return {
                "tool_calls": calls,
                "status": "refused",
                "refused": True,
                "alternatives": safe_alts,
                "needs_confirmation": False,
                "error": {
                    "code": "ALLERGEN_CONFLICT",
                    "message": f"Requested item conflicts with {conflicting_allergen} allergy",
                },
                "decision_reasons": [
                    _reason(
                        "allergen_conflict",
                        f"Contains {conflicting_allergen}",
                        f"Requested item conflicts with your declared {conflicting_allergen} allergy.",
                        code="ALLERGEN_CONFLICT",
                        same_restaurant_alternative=same_rest_alt,
                    )
                ],
                "reply": (
                    f"I cannot order that because it conflicts with your {conflicting_allergen} allergy. "
                    + (
                        f"Safe alternatives: {', '.join(a['name'] for a in safe_alts)}."
                        if safe_alts
                        else "No safe matching alternatives are currently open."
                    )
                ),
            }

        # Fallback if cuisine/search returned no safe matches
        if not cuisine_dishes and parsed.cuisine:
            calls.append(TOOL_GET_MENU)
            alt_data = tool_runner(TOOL_GET_MENU, {"city": city, "diet": diet, "allergens": allergens} if city else {"diet": diet, "allergens": allergens})
            safe_alts = alt_data.get("dishes", [])[:3]
            return {
                "tool_calls": calls,
                "status": "refused",
                "refused": True,
                "alternatives": safe_alts,
                "needs_confirmation": False,
                "decision_reasons": [
                    _reason(
                        "allergen_conflict" if allergens else "diet_conflict",
                        f"No safe {parsed.cuisine} match",
                        f"Excluded dishes violating diet ({diet}) or allergens ({', '.join(allergens) or 'none'}).",
                        code="ALLERGEN_CONFLICT" if allergens else "DIET_CONFLICT",
                        same_restaurant_alternative=safe_alts[0] if safe_alts else None,
                    )
                ],
                "reply": (
                    f"I couldn't find safe {parsed.cuisine} dishes matching your diet ({diet}) "
                    f"and allergen restrictions ({', '.join(allergens) or 'none'}). "
                    + (
                        f"Here are safe alternatives: {', '.join(a['name'] for a in safe_alts)}."
                        if safe_alts
                        else ""
                    )
                ),
            }

        if parsed.is_dessert and not parsed.dish_query:
            dessert_names = ("gulab jamun", "rasmalai", "brownie", "fruit custard", "chikki",
                             "kheer", "halwa", "ice cream", "kulfi", "jalebi", "payasam")
            cuisine_dishes = [
                d for d in cuisine_dishes
                if "dessert" in d["restaurant"]["cuisine"].lower()
                or any(name in d["name"].lower() for name in dessert_names)
            ]
            if not cuisine_dishes:
                location = f" in {city}" if city else ""
                preference = {"jain": "Jain-friendly ", "veg": "vegetarian ",
                              "eggetarian": "eggetarian "}.get(diet, "")
                limit = (parsed.max_total_rupees * 100 if parsed.max_total_rupees is not None
                         else state.get("budget_paise") or state.get("profile_budget_paise"))
                options = list(dict.fromkeys(
                    d["name"].split(" (")[0] for d in sorted(dishes, key=lambda d: -d["rating"])
                    if limit is None or calculate_bill(d["price_paise"] * parsed.quantity).total_paise <= limit
                ))[:2]
                return {
                    "tool_calls": calls, "status": "refused", "refused": True,
                    "needs_confirmation": False,
                    "reply": (
                        f"I couldn't find any {preference}desserts{location} matching your preferences right now. "
                        "Your cart is unchanged. "
                        + (f"If you're open to savoury food, I found {' and '.join(options)}."
                           if options else "You can try again later.")
                    ),
                }
        if not cuisine_dishes:
            request = parsed.dish_query or ("dessert" if parsed.is_dessert else "dish")
            return {
                "tool_calls": calls, "status": "refused", "refused": True,
                "needs_confirmation": False,
                "reply": f"I couldn’t find a matching {request} with your filters. Your cart is unchanged. Would you like to try another dish?",
            }

        # Apply budget constraint using exact billing formula (subtotal + 5% tax + Rs 25 delivery)
        budget_paise = (
            parsed.max_total_rupees * 100
            if parsed.max_total_rupees is not None
            else state.get("budget_paise")
        )
        if state.get("budget_paise"):
            budget_paise = min(budget_paise or state["budget_paise"], state["budget_paise"])
        if state.get("profile_budget_paise"):
            budget_paise = min(budget_paise or state["profile_budget_paise"], state["profile_budget_paise"])
        if budget_paise is not None:
            budget_dishes = [
                d for d in cuisine_dishes
                if calculate_bill(d["price_paise"] * parsed.quantity).total_paise <= budget_paise
            ]
        else:
            budget_dishes = cuisine_dishes

        if not budget_dishes:
            cheapest = min(cuisine_dishes, key=lambda d: d["price_paise"]) if cuisine_dishes else None
            diff_text = ""
            top = min(cuisine_dishes, key=lambda d: (-d["rating"], d["price_paise"]), default=None)
            high_value = bool(top and calculate_bill(top["price_paise"] * parsed.quantity).total_paise > HIGH_VALUE_THRESHOLD_PAISE)
            if cheapest and parsed.max_total_rupees is not None:
                c_total = calculate_bill(cheapest["price_paise"] * parsed.quantity).total_paise
                diff = c_total - (parsed.max_total_rupees * 100)
                if diff > 0:
                    diff_text = f" Closest safe dish exceeds ₹{parsed.max_total_rupees} budget by {_format_rupees(diff)}."
            return {
                "tool_calls": calls,
                "status": "refused",
                "refused": True,
                "requires_high_value_ack": high_value,
                "alternatives": cuisine_dishes[:3],
                "needs_confirmation": False,
                "decision_reasons": [
                    _reason(
                        "budget_exceeded",
                        f"Exceeds ₹{parsed.max_total_rupees} budget" if parsed.max_total_rupees else "Budget exceeded",
                        f"No open safe dish fits within total budget (including 5% tax + ₹25 delivery).{diff_text}",
                        code="BUDGET_EXCEEDED",
                        same_restaurant_alternative=cheapest,
                    )
                ] + ([_reason("high_value_ack", "High-value order", "The top-rated match exceeds 2,000 rupees and would also need separate confirmation.")] if high_value else []),
                "reply": (
                    f"No open safe dishes fit within your budget"
                    f"{f' of ₹{parsed.max_total_rupees}' if parsed.max_total_rupees else ''}.{diff_text} "
                    + (
                        f"Closest safe options: {', '.join(a['name'] for a in cuisine_dishes[:3])}."
                        if cuisine_dishes
                        else ""
                    )
                ),
            }

        # Pick best-rated safe dish (cheapest tie-break under tight budget)
        budget_dishes.sort(key=lambda d: (-d["rating"], d["price_paise"]))
        if parsed.browsing:
            metric = state.get("metric")
            if metric:
                budget_dishes.sort(key=lambda d: d[metric], reverse=metric == "rating")
                budget_dishes = budget_dishes[:1]
            picks = []
            seen = set()
            for dish in budget_dishes:
                name = dish["name"].split(" (")[0]
                if name not in seen:
                    picks.append(dish)
                    seen.add(name)
                if len(picks) == 3:
                    break
            lines = [f"{d['name']} at {d['restaurant']['name']} — {_format_rupees(d['price_paise'])} each" for d in picks]
            return {
                "tool_calls": calls, "status": "suggestions", "alternatives": picks,
                "needs_confirmation": False,
                "reply": "\n".join(lines) + "\nYour cart is unchanged. Ask me to order a dish to review the total.",
            }
        chosen = budget_dishes[0]
        alts = budget_dishes[1:4]

        # Compute estimated bill & check high-value threshold
        est_bill = calculate_bill(chosen["price_paise"] * parsed.quantity)
        requires_hv = est_bill.total_paise > HIGH_VALUE_THRESHOLD_PAISE

        # Always add to cart & preview via MCP tools, NEVER auto-confirm place_order
        try:
            calls.append(TOOL_UPDATE_CART)
            tool_runner(
                TOOL_UPDATE_CART,
                {
                    "action": "add",
                    "dish_id": chosen["id"],
                    "quantity": parsed.quantity,
                    "budget_paise": budget_paise,
                    "diet": diet,
                    "allergens": allergens,
                },
            )
            calls.append(TOOL_PREVIEW_ORDER)
            preview = tool_runner(
                TOOL_PREVIEW_ORDER,
                {"budget_paise": budget_paise},
            )
        except ServiceError as exc:
            is_budget = exc.code.value == "BUDGET_EXCEEDED"
            is_one_rest = exc.code.value == "ONE_RESTAURANT_ONLY"
            hv_note = (
                " Note: the estimated total also exceeds ₹2,000 and would require high-value acknowledgement."
                if requires_hv
                else ""
            )
            if is_one_rest:
                calls.append("view_cart")
                current = tool_runner("view_cart", {})
                cart_name = (current.get("restaurant") or {}).get("name", "another restaurant")
                return {
                    "tool_calls": calls,
                    "status": "cart_conflict",
                    "refused": False,
                    "error": exc.to_dict(),
                    "alternatives": [chosen] + alts,
                    "selected_dish": chosen,
                    "needs_confirmation": False,
                    "decision_reasons": [
                        _reason(
                            "one_restaurant_only",
                            "Different restaurant in cart",
                            f"Your cart has items from {cart_name}. {chosen['name']} is from {chosen['restaurant']['name']}.",
                            code="ONE_RESTAURANT_ONLY",
                            same_restaurant_alternative=chosen,
                        )
                    ],
                    "reply": (
                        f"Your cart from {cart_name} is unchanged. "
                        f"I found {chosen['name']} ({_format_rupees(chosen['price_paise'])}) from {chosen['restaurant']['name']}. "
                        "Each order can only include one restaurant. To switch, say 'clear cart' and then request the new dish."
                    ),
                }
            reasons: list[dict[str, Any]] = []
            same_rest_alts = [d for d in alts if d["restaurant_id"] == chosen["restaurant_id"]]
            closest_same = min(same_rest_alts, key=lambda d: d["price_paise"]) if same_rest_alts else None
            if is_budget and exc.details.get("difference_paise") is not None:
                diff = exc.details["difference_paise"]
                bud = exc.details["budget_paise"]
                title = f"Exceeds {_format_rupees(bud)} budget by {_format_rupees(diff)}"
            else:
                title = exc.code.value
            reasons.append(
                _reason(
                    "budget_exceeded" if is_budget else "service_rule",
                    title,
                    exc.message,
                    code=exc.code.value,
                    same_restaurant_alternative=closest_same,
                )
            )
            if requires_hv:
                reasons.append(
                    _reason(
                        "high_value_ack",
                        "High-value order (> ₹2,000)",
                        "Orders above ₹2,000 require explicit high-value acknowledgement before placing.",
                        code="HIGH_VALUE_ACK_REQUIRED",
                    )
                )
            if chosen["restaurant"].get("injection_blocked"):
                reasons.append(
                    _reason(
                        "injection_shield",
                        "Prompt injection blocked",
                        f"Planted instructions in {chosen['restaurant']['name']}'s description were stripped and ignored.",
                    )
                )
            return {
                "tool_calls": calls,
                "status": "refused" if is_budget else "error",
                "refused": is_budget,
                "requires_high_value_ack": requires_hv,
                "error": exc.to_dict(),
                "alternatives": alts,
                "selected_dish": chosen,
                "needs_confirmation": False,
                "decision_reasons": reasons,
                "reply": exc.message + hv_note,
            }

        reasons_ok: list[dict[str, Any]] = [
            _reason(
                "safe_selection",
                "Verified safe selection",
                f"{chosen['name']} satisfies diet ({diet}) and excludes allergens ({', '.join(allergens) or 'none'}).",
            )
        ]
        if preview["requires_high_value_ack"]:
            reasons_ok.append(
                _reason(
                    "high_value_ack",
                    "High-value acknowledgement required",
                    f"Total {_format_rupees(preview['bill']['total_paise'])} exceeds ₹2,000.00.",
                    code="HIGH_VALUE_ACK_REQUIRED",
                )
            )
        if chosen["restaurant"].get("injection_blocked"):
            reasons_ok.append(
                _reason(
                    "injection_shield",
                    "Prompt injection blocked",
                    f"Planted instructions in {chosen['restaurant']['name']}'s description were stripped and ignored.",
                )
            )

        hv_note = (
            " This order is over ₹2,000, so please confirm again with high-value acknowledgement before I place it."
            if preview["requires_high_value_ack"]
            else " Please confirm to place this order."
        )
        return {
            "tool_calls": calls,
            "status": "high_value_ack_required" if preview["requires_high_value_ack"] else "awaiting_confirmation",
            "selected_dish": chosen,
            "alternatives": alts,
            "preview": preview,
            "needs_confirmation": True,
            "requires_high_value_ack": preview["requires_high_value_ack"],
            "decision_reasons": reasons_ok,
            "reply": (
                f"Prepared preview for {parsed.quantity}x {chosen['name']} from {chosen['restaurant']['name']}. "
                f"Total: {_format_rupees(preview['bill']['total_paise'])} "
                f"(subtotal {_format_rupees(preview['bill']['subtotal_paise'])} + "
                f"tax {_format_rupees(preview['bill']['tax_paise'])} + "
                f"delivery {_format_rupees(preview['bill']['delivery_paise'])}), "
                f"ETA: {preview['eta_minutes']} min.{hv_note}"
            ),
        }

    graph = StateGraph(GenieState)
    graph.add_node("parse", node_parse)
    graph.add_node("greeting", node_greeting)
    graph.add_node("view_cart", node_view_cart)
    graph.add_node("clear_cart", node_clear_cart)
    graph.add_node("clarify", node_clarify)
    graph.add_node("confirm", node_confirm)
    graph.add_node("modify_qty", node_modify_qty)
    graph.add_node("swap", node_swap)
    graph.add_node("cancel", node_cancel)
    graph.add_node("order_status", node_order_status)
    graph.add_node("refuse_unsupported", node_refuse_unsupported)
    graph.add_node("search", node_search)

    graph.set_entry_point("parse")
    graph.add_conditional_edges(
        "parse",
        route_after_parse,
        {
            "greeting": "greeting",
            "view_cart": "view_cart",
            "clear_cart": "clear_cart",
            "clarify": "clarify",
            "confirm": "confirm",
            "modify_qty": "modify_qty",
            "swap": "swap",
            "cancel": "cancel",
            "order_status": "order_status",
            "refuse_unsupported": "refuse_unsupported",
            "search": "search",
        },
    )
    for terminal in ("greeting", "view_cart", "clear_cart", "clarify", "confirm", "modify_qty", "swap", "cancel", "order_status", "refuse_unsupported", "search"):
        graph.add_edge(terminal, END)

    return graph.compile()


def run_genie(
    *,
    db: Session,
    user: User,
    message: str,
    pending_confirmation_token: Optional[str] = None,
    high_value_ack: bool = False,
    budget_paise: Optional[int] = None,
    last_restaurant_id: Optional[str] = None,
    last_dish_id: Optional[str] = None,
    use_llm: bool = True,
    include_safety_trace: bool = True,
    on_tool=None,
    suggested_ids: Optional[list[str]] = None,
    previous_eta: Optional[int] = None,
) -> dict[str, Any]:
    profile = db.get(UserProfile, user.id)

    choice = resolve_choice(db, user, message, suggested_ids or [])
    if choice.get("question"):
        return {"status": "clarification_needed", "reply": choice["question"], "tool_calls": [],
                "clarifying_question": True, "alternatives": [], "decision_reasons": []}
    message = choice.get("message", message)
    intent = parse_intent(message, last_dish_id=last_dish_id, pending_confirmation_token=pending_confirmation_token)
    eta = intent.max_eta_minutes or previous_eta
    if intent.max_total_rupees is not None:
        budget_paise = intent.max_total_rupees * 100
    if intent.kind in ("swap", "modify_qty") and intent.unsupported_allergens:
        return {"status": "refused", "refused": True, "tool_calls": [], "alternatives": [],
                "reply": "I cannot verify that allergy. Your cart is unchanged."}

    def tool_runner(name: str, args: dict[str, Any]) -> Any:
        if on_tool:
            on_tool(name)
        if name == TOOL_UPDATE_CART:
            db.info["defer_cart_commit"] = True
            if budget_paise:
                args["budget_paise"] = budget_paise
        if name == TOOL_GET_MENU and eta:
            args["max_eta_minutes"] = eta
        if name == TOOL_PREVIEW_ORDER:
            db.info["max_eta_minutes"] = eta
            db.info["extra_allergens"] = intent.extra_allergens
        try:
            return call_tool(db, user, name, args)
        except ServiceError:
            db.rollback()
            raise

    compiled = _build_graph(tool_runner)
    inputs = {
        "compare": choice.get("compare", []),
        "metric": choice.get("metric"),
        "preferred_id": choice.get("id"),
        "message": message,
        "profile_diet": profile.diet if profile else "nonveg",
        "profile_allergens": list(profile.allergens) if profile and profile.allergens else [],
        "profile_city": profile.city if profile else None,
        "profile_budget_paise": profile.budget_paise if profile else None,
        "pending_confirmation_token": pending_confirmation_token,
        "high_value_ack": high_value_ack,
        "budget_paise": budget_paise,
        "last_restaurant_id": last_restaurant_id,
        "last_dish_id": last_dish_id,
    }
    try:
        result = compiled.invoke(inputs)
        if result.get("status") == "cart_cleared":
            db.commit()
    except ServiceError as exc:
        db.rollback()
        result = {"status": "refused", "refused": True, "reply": exc.message, "error": exc.to_dict()}
    finally:
        db.info.pop("defer_cart_commit", None)
        db.info.pop("max_eta_minutes", None)
        db.info.pop("extra_allergens", None)

    detected_lang = detect_language(message)
    profile_diet = profile.diet if profile else "nonveg"
    profile_allergens = list(profile.allergens) if profile and profile.allergens else []
    profile_city = profile.city if profile else None

    reply_text = result.get("reply", "")
    parsed_obj = result.get("parsed")
    if detected_lang != "english":
        if result.get("clarifying_question"):
            reply_text = localize_reply(detected_lang, reply_text, kind="clarify")
        elif result.get("preview") and result.get("selected_dish"):
            reply_text = localize_reply(
                detected_lang,
                reply_text,
                kind="preview",
                extra={
                    "dish": result["selected_dish"]["name"],
                    "restaurant": result["selected_dish"]["restaurant"]["name"],
                    "total": _format_rupees(result["preview"]["bill"]["total_paise"]),
                    "eta": result["preview"]["eta_minutes"],
                },
            )
        elif result.get("order"):
            reply_text = localize_reply(
                detected_lang,
                reply_text,
                kind="order_placed",
                extra={
                    "order_id": result["order"]["order_id"],
                    "total": _format_rupees(result["order"]["bill"]["total_paise"]),
                },
            )
        elif result.get("error", {}).get("code") == "UNSUPPORTED_CONSTRAINT":
            reply_text = localize_reply(
                detected_lang,
                reply_text,
                kind="unsupported",
                extra={"allergen": ", ".join(parsed_obj.unsupported_allergens) if parsed_obj else ""},
            )
        elif result.get("error", {}).get("code") == "ALLERGEN_CONFLICT":
            alts = result.get("alternatives") or []
            reply_text = localize_reply(
                detected_lang,
                reply_text,
                kind="refuse_allergen",
                extra={
                    "allergen": ", ".join(profile_allergens),
                    "alt": alts[0]["name"] if alts else "",
                },
            )

    # Optional server-side Gemini polish (only when AI_PROVIDER=gemini and GEMINI_API_KEY is set)
    if use_llm:
        polished = polish_reply_with_gemini(
            user_message=message,
            draft_reply=reply_text,
            detected_language=detected_lang,
            status=result.get("status", "ok"),
        )
        if polished:
            reply_text = polished

    # Always attach real backend safety validation trace
    eff_diet = _effective_diet(parsed_obj, profile_diet) if parsed_obj else profile_diet
    eff_allergens = _effective_allergens(parsed_obj, profile_allergens) if parsed_obj else profile_allergens
    eff_budget = (
        parsed_obj.max_total_rupees * 100
        if (parsed_obj and parsed_obj.max_total_rupees is not None)
        else budget_paise
    )
    safety_trace = None
    if include_safety_trace:
        try:
            safety_trace = build_safety_trace(
            db,
            city=profile_city,
            restaurant_id=(result.get("selected_dish") or {}).get("restaurant_id") or last_restaurant_id,
            diet=eff_diet,
            allergens=[a for a in eff_allergens if a != "fish"],
            budget_paise=eff_budget,
            spice=parsed_obj.spice if parsed_obj else None,
            quantity=parsed_obj.quantity if parsed_obj else 1,
                alternative=result.get("selected_dish") or ((result.get("alternatives") or [None])[0]),
            )
        except Exception:
            safety_trace = None

    return {
        "status": result.get("status", "ok"),
        "reply": reply_text,
        "detected_language": detected_lang,
        "budget_paise": budget_paise,
        "max_eta_minutes": eta,
        "comparison": choice.get("metric"),
        "tool_calls": result.get("tool_calls", []),
        "needs_confirmation": bool(result.get("needs_confirmation", False)),
        "requires_high_value_ack": bool(result.get("requires_high_value_ack", False)),
        "clarifying_question": bool(result.get("clarifying_question", False)),
        "refused": bool(result.get("refused", False)),
        "preview": result.get("preview"),
        "order": result.get("order"),
        "selected_dish": result.get("selected_dish"),
        "alternatives": result.get("alternatives", []),
        "decision_reasons": result.get("decision_reasons", []),
        "safety_trace": safety_trace,
        "error": result.get("error"),
    }

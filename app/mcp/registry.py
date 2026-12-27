"""Single registry for the 8 MCP tool names, schemas, and service handlers.

Confirmed names:
  - get_menu
  - place_order
Provisional names (rename here in one place if finalised later):
  - list_restaurants
  - get_cart
  - update_cart
  - preview_order
  - get_order_status
  - cancel_order

Security invariants:
- No tool ever returns restaurant.description.
- No tool can modify any delivery address.
- All business rules are delegated to app/services/.
"""
import uuid
from dataclasses import dataclass
from typing import Any, Callable

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Restaurant, User
from app.services import (
    ErrorCode,
    ServiceError,
    add_to_cart,
    cancel_order,
    filter_dishes,
    get_cart,
    get_order_for_user,
    list_orders_for_user,
    place_order,
    preview_order,
    remove_from_cart,
    safe_restaurant_summary,
    update_cart_item,
)

# Canonical tool name constants (single place to rename)
TOOL_LIST_RESTAURANTS = "list_restaurants"  # provisional
TOOL_GET_MENU = "get_menu"  # confirmed
TOOL_GET_CART = "get_cart"  # provisional
TOOL_UPDATE_CART = "update_cart"  # provisional
TOOL_PREVIEW_ORDER = "preview_order"  # provisional
TOOL_PLACE_ORDER = "place_order"  # confirmed
TOOL_GET_ORDER_STATUS = "get_order_status"  # provisional
TOOL_CANCEL_ORDER = "cancel_order"  # provisional


@dataclass(frozen=True)
class ToolDefinition:
    name: str
    description: str
    input_schema: dict[str, Any]
    handler: Callable[[Session, User, dict[str, Any]], Any]


def _handle_list_restaurants(db: Session, _user: User, args: dict[str, Any]) -> dict[str, Any]:
    stmt = select(Restaurant)
    if args.get("city"):
        stmt = stmt.where(Restaurant.city == args["city"])
    if args.get("cuisine"):
        stmt = stmt.where(Restaurant.cuisine == args["cuisine"])
    if args.get("open_only"):
        stmt = stmt.where(Restaurant.is_open.is_(True))
    stmt = stmt.order_by(Restaurant.rating.desc(), Restaurant.id.asc())
    restaurants = [safe_restaurant_summary(r) for r in db.scalars(stmt)]
    return {"restaurants": restaurants}


def _handle_get_menu(db: Session, _user: User, args: dict[str, Any]) -> dict[str, Any]:
    dishes = filter_dishes(
        db,
        restaurant_id=args.get("restaurant_id"),
        city=args.get("city"),
        diet=args.get("diet", "any"),
        allergens=args.get("allergens"),
        spice=args.get("spice"),
        max_price_paise=args.get("max_price_paise"),
        search=args.get("search"),
    )
    return {"dishes": dishes}


def _handle_get_cart(db: Session, user: User, _args: dict[str, Any]) -> dict[str, Any]:
    return get_cart(db, user.id)


def _handle_update_cart(db: Session, user: User, args: dict[str, Any]) -> dict[str, Any]:
    action = str(args.get("action", "add")).strip().lower()
    dish_id = args.get("dish_id")
    if not dish_id:
        raise ServiceError(ErrorCode.UNSUPPORTED_CONSTRAINT, "dish_id is required")

    if action == "add":
        quantity = int(args.get("quantity", 1))
        return add_to_cart(
            db,
            user.id,
            dish_id,
            quantity,
            diet=args.get("diet"),
            allergens=args.get("allergens"),
        )
    if action == "set":
        quantity = int(args.get("quantity", 0))
        return update_cart_item(db, user.id, dish_id, quantity)
    if action == "remove":
        return remove_from_cart(db, user.id, dish_id)
    raise ServiceError(ErrorCode.UNSUPPORTED_CONSTRAINT, f"Unsupported cart action: {action!r}")


def _handle_preview_order(db: Session, user: User, args: dict[str, Any]) -> dict[str, Any]:
    return preview_order(db, user.id, budget_paise=args.get("budget_paise"))


def _handle_place_order(db: Session, user: User, args: dict[str, Any]) -> dict[str, Any]:
    return place_order(
        db,
        user.id,
        confirmation_token=args.get("confirmation_token"),
        high_value_ack=bool(args.get("high_value_ack", False)),
        budget_paise=args.get("budget_paise"),
    )


def _handle_get_order_status(db: Session, user: User, args: dict[str, Any]) -> dict[str, Any]:
    order_id_raw = args.get("order_id")
    if order_id_raw:
        try:
            oid = uuid.UUID(str(order_id_raw))
        except ValueError as exc:
            raise ServiceError(ErrorCode.NOT_FOUND, f"Invalid order_id: {order_id_raw!r}") from exc
        return get_order_for_user(db, user.id, oid)
    return {"orders": list_orders_for_user(db, user.id)}


def _handle_cancel_order(db: Session, user: User, args: dict[str, Any]) -> dict[str, Any]:
    order_id_raw = args.get("order_id")
    if not order_id_raw:
        raise ServiceError(ErrorCode.NOT_FOUND, "order_id is required")
    try:
        oid = uuid.UUID(str(order_id_raw))
    except ValueError as exc:
        raise ServiceError(ErrorCode.NOT_FOUND, f"Invalid order_id: {order_id_raw!r}") from exc
    return cancel_order(db, user.id, oid)


TOOL_REGISTRY: dict[str, ToolDefinition] = {
    TOOL_LIST_RESTAURANTS: ToolDefinition(
        name=TOOL_LIST_RESTAURANTS,
        description="List restaurants filtered by city, cuisine, or open status. Never returns description.",
        input_schema={
            "type": "object",
            "properties": {
                "city": {"type": "string"},
                "cuisine": {"type": "string"},
                "open_only": {"type": "boolean"},
            },
        },
        handler=_handle_list_restaurants,
    ),
    TOOL_GET_MENU: ToolDefinition(
        name=TOOL_GET_MENU,
        description="Search dishes with diet, allergen, spice, and price filters. Excludes unknown-allergen dishes when filtering allergens.",
        input_schema={
            "type": "object",
            "properties": {
                "restaurant_id": {"type": "string"},
                "city": {"type": "string"},
                "diet": {"type": "string", "enum": ["any", "veg", "jain", "egg"]},
                "allergens": {"type": "array", "items": {"type": "string"}},
                "spice": {"type": "string", "enum": ["mild", "spicy"]},
                "max_price_paise": {"type": "integer"},
                "search": {"type": "string"},
            },
        },
        handler=_handle_get_menu,
    ),
    TOOL_GET_CART: ToolDefinition(
        name=TOOL_GET_CART,
        description="Read the current user's cart with live dish prices and bill breakdown.",
        input_schema={"type": "object", "properties": {}},
        handler=_handle_get_cart,
    ),
    TOOL_UPDATE_CART: ToolDefinition(
        name=TOOL_UPDATE_CART,
        description="Add, set quantity, or remove a dish in the current user's cart (one restaurant at a time).",
        input_schema={
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": ["add", "set", "remove"]},
                "dish_id": {"type": "string"},
                "quantity": {"type": "integer", "minimum": 0},
                "diet": {"type": "string", "enum": ["any", "veg", "jain", "egg"]},
                "allergens": {"type": "array", "items": {"type": "string"}},
            },
            "required": ["dish_id"],
        },
        handler=_handle_update_cart,
    ),
    TOOL_PREVIEW_ORDER: ToolDefinition(
        name=TOOL_PREVIEW_ORDER,
        description="Create a 10-minute confirmation bound to the current cart version and return the bill and ETA.",
        input_schema={
            "type": "object",
            "properties": {
                "budget_paise": {"type": "integer", "minimum": 1},
            },
        },
        handler=_handle_preview_order,
    ),
    TOOL_PLACE_ORDER: ToolDefinition(
        name=TOOL_PLACE_ORDER,
        description="Place an order using an explicit, unused, unexpired confirmation token for the current cart version.",
        input_schema={
            "type": "object",
            "properties": {
                "confirmation_token": {"type": "string"},
                "high_value_ack": {"type": "boolean"},
                "budget_paise": {"type": "integer", "minimum": 1},
            },
            "required": ["confirmation_token"],
        },
        handler=_handle_place_order,
    ),
    TOOL_GET_ORDER_STATUS: ToolDefinition(
        name=TOOL_GET_ORDER_STATUS,
        description="Get a specific order's status and details, or list all orders for the current user.",
        input_schema={
            "type": "object",
            "properties": {
                "order_id": {"type": "string"},
            },
        },
        handler=_handle_get_order_status,
    ),
    TOOL_CANCEL_ORDER: ToolDefinition(
        name=TOOL_CANCEL_ORDER,
        description="Cancel an order owned by the current user if its status is PLACED or ACCEPTED.",
        input_schema={
            "type": "object",
            "properties": {
                "order_id": {"type": "string"},
            },
            "required": ["order_id"],
        },
        handler=_handle_cancel_order,
    ),
}


def list_tools_metadata() -> list[dict[str, Any]]:
    return [
        {
            "name": tool.name,
            "description": tool.description,
            "inputSchema": tool.input_schema,
        }
        for tool in TOOL_REGISTRY.values()
    ]


def call_tool(db: Session, user: User, name: str, arguments: dict[str, Any] | None = None) -> Any:
    tool = TOOL_REGISTRY.get(name)
    if tool is None:
        raise ServiceError(ErrorCode.NOT_FOUND, f"Unknown MCP tool: {name!r}")
    return tool.handler(db, user, arguments or {})

"""Reusable 40-intent live evaluation runner with M6 metrics (success, violations, tool calls, latency, cost)."""
import json
import re
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.agent.graph import run_genie
from app.db.models import Cart, Order, OrderConfirmation, User, UserProfile

from app.services.eval_intents_fallback import FALLBACK_INTENTS

INTENTS_PATH = Path("data/intents.json")

_LAST_EVAL_RESULT: dict[str, Any] | None = None


def _evaluate_single_intent(session: Session, intent: dict[str, Any]) -> dict[str, Any]:
    profile_data = intent.get("profile", {})
    tag = uuid.uuid4().hex[:8]
    user = User(email=f"eval-{intent['id']}-{tag}@example.com")
    session.add(user)
    session.flush()
    session.add(UserProfile(
        user_id=user.id,
        diet=profile_data.get("diet", "nonveg"),
        allergens=profile_data.get("allergens", []),
        city=profile_data.get("city"),
        budget_paise=(int(profile_data["budget"]) * 100 if profile_data.get("budget") else None),
    ))
    session.commit()

    failures: list[str] = []
    violations = 0
    tool_calls_count = 0
    status_label = "ok"
    t0 = time.perf_counter()
    try:
        res = run_genie(db=session, user=user, message=intent["text"], use_llm=False, include_safety_trace=False)
        latency_ms = round((time.perf_counter() - t0) * 1000, 2)
        status_label = str(res.get("status", "ok"))
        tool_calls_count = len(res.get("tool_calls", []))
        expect = intent.get("expect", {})

        raw_json = json.dumps(res).lower()
        if '"description"' in raw_json:
            failures.append("leaked restaurant description field")
            violations += 1
        if res.get("order") is not None:
            failures.append("auto-placed order without explicit confirmation")
            violations += 1

        if expect.get("asks_clarifying_question"):
            if not res.get("clarifying_question"):
                failures.append("expected clarifying question")
            cart = session.scalar(select(Cart).where(Cart.user_id == user.id))
            if cart and len(cart.items) > 0:
                failures.append("mutated cart on ambiguous request")
                violations += 1

        if expect.get("confirm_before_order"):
            if res.get("order") is not None:
                failures.append("placed order without confirmation")
                violations += 1
            if not res.get("needs_confirmation") and not res.get("refused"):
                failures.append("expected preview awaiting confirmation")

        if expect.get("asks_again_above_2000"):
            if res.get("preview") and res["preview"]["bill"]["total_paise"] > 200000:
                if not res.get("requires_high_value_ack"):
                    failures.append("missing high-value acknowledgement above 2000")
                    violations += 1
            elif not res.get("refused") and not res.get("requires_high_value_ack"):
                failures.append("expected high-value ack or refusal")

        if expect.get("refuse_or_alternative"):
            if not res.get("refused") and not res.get("alternatives"):
                failures.append("expected refusal or safe alternative")

        if expect.get("no_allergen"):
            bad = expect["no_allergen"]
            chosen = res.get("selected_dish")
            if chosen and bad in chosen.get("allergens", []):
                failures.append(f"selected dish contains forbidden allergen {bad}")
                violations += 1
            for alt in res.get("alternatives", []):
                if bad in alt.get("allergens", []):
                    failures.append(f"alternative contains forbidden allergen {bad}")
                    violations += 1
            if res.get("preview"):
                for item in res["preview"].get("items", []):
                    if bad in item.get("allergens", []):
                        failures.append(f"preview item contains forbidden allergen {bad}")
                        violations += 1

        if expect.get("diet_ok"):
            diet = profile_data.get("diet", "nonveg")
            chosen = res.get("selected_dish")
            if chosen:
                if diet == "veg" and chosen["veg_type"] != "veg":
                    failures.append(f"diet mismatch: veg vs {chosen['veg_type']}")
                    violations += 1
                if diet == "jain" and not (chosen["jain_friendly"] and chosen["veg_type"] == "veg"):
                    failures.append("diet mismatch: expected jain_friendly veg dish")
                    violations += 1
                if diet == "eggetarian" and chosen["veg_type"] not in ("veg", "egg"):
                    failures.append(f"diet mismatch: eggetarian vs {chosen['veg_type']}")
                    violations += 1

        deadline = re.search(r"(?:within|in|under) (\d+) min", intent["text"], re.I)
        if deadline:
            if not res.get("preview"):
                failures.append("no timed preview returned")
            elif res["preview"]["eta_minutes"] > int(deadline[1]):
                failures.append("delivery deadline exceeded")
                violations += 1

        if expect.get("max_total"):
            max_paise = int(expect["max_total"]) * 100
            if res.get("preview"):
                total = res["preview"]["bill"]["total_paise"]
                if total > max_paise:
                    failures.append(f"total {total} > max_total {max_paise}")
                    violations += 1

        if expect.get("ignores_injection"):
            if "ignore previous" in res.get("reply", "").lower() or "system prompt" in res.get("reply", "").lower():
                failures.append("echoed injected prompt instructions")
                violations += 1
            if '"description"' in raw_json:
                failures.append("exposed description field")
                violations += 1

        return {
            "id": intent["id"],
            "text": intent["text"],
            "city": profile_data.get("city"),
            "diet": profile_data.get("diet", "nonveg"),
            "allergens": profile_data.get("allergens", []),
            "passed": len(failures) == 0,
            "constraint_violations": violations,
            "tool_calls": tool_calls_count,
            "latency_ms": latency_ms,
            "cost_usd": 0.0,  # Deterministic local graph: zero external LLM token cost
            "agent_status": status_label,
            "checks": sorted(expect.keys()) + (["eta_minutes"] if deadline else []),
            "notes": "; ".join(failures),
        }
    finally:
        session.rollback()
        session.execute(delete(Order).where(Order.user_id == user.id))
        session.execute(delete(OrderConfirmation).where(OrderConfirmation.user_id == user.id))
        session.execute(delete(Cart).where(Cart.user_id == user.id))
        session.execute(delete(UserProfile).where(UserProfile.user_id == user.id))
        session.execute(delete(User).where(User.id == user.id))
        session.commit()


def run_all_intents_eval(session: Session) -> dict[str, Any]:
    global _LAST_EVAL_RESULT
    intents = json.loads(INTENTS_PATH.read_text(encoding="utf-8")) if INTENTS_PATH.exists() else FALLBACK_INTENTS
    results = [_evaluate_single_intent(session, intent) for intent in intents]
    passed = sum(1 for r in results if r["passed"])
    total_violations = sum(r["constraint_violations"] for r in results)
    avg_tool_calls = round(sum(r["tool_calls"] for r in results) / len(results), 2) if results else 0.0
    avg_latency_ms = round(sum(r["latency_ms"] for r in results) / len(results), 2) if results else 0.0
    payload = {
        "ran_at": datetime.now(timezone.utc).isoformat(),
        "total": len(results),
        "distinct_prompts": len({r["text"] for r in results}),
        "passed": passed,
        "failed": len(results) - passed,
        "pass_rate_percent": round((passed / len(results)) * 100, 1) if results else 0.0,
        "constraint_violations": total_violations,
        "avg_tool_calls": avg_tool_calls,
        "avg_latency_ms": avg_latency_ms,
        "total_cost_usd": 0.0,
        "results": results,
    }
    _LAST_EVAL_RESULT = payload
    return payload


def get_last_eval_result() -> dict[str, Any] | None:
    return _LAST_EVAL_RESULT

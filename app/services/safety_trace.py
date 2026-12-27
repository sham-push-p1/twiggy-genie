"""Backend safety validation & decision-trace engine.

Evaluates candidate dishes strictly in Python from live DB records — never invented by an LLM.
"""
from typing import Any, Iterable, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.db.models import Dish
from app.services.billing import calculate_bill
from app.services.filters import dish_matches_diet, validate_allergens, validate_diet


def validate_dish_trace(
    dish: Dish,
    *,
    diet: str,
    forbidden_allergens: set[str],
    budget_paise: Optional[int] = None,
    spice: Optional[str] = None,
    quantity: int = 1,
    alternative: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Return structured validation checks for a single dish."""
    checks: list[dict[str, Any]] = []
    dish_allergens = {da.allergen for da in dish.allergens}

    # 1. Diet check
    diet_ok = dish_matches_diet(dish, diet)
    checks.append({
        "rule": "diet",
        "passed": diet_ok,
        "reason": (
            f"Matches {diet} diet"
            if diet_ok
            else f"Dish is {dish.veg_type}" + ("" if dish.jain_friendly else ", not jain-friendly")
        ),
    })

    # 2. Allergen check
    if forbidden_allergens:
        if not dish.allergens_known:
            allergen_ok = False
            allergen_reason = "Allergen data unknown — cannot confirm safe"
        else:
            overlap = sorted(dish_allergens & forbidden_allergens)
            allergen_ok = len(overlap) == 0
            allergen_reason = (
                "No excluded allergens detected"
                if allergen_ok
                else f"Contains {', '.join(overlap)}"
            )
    else:
        allergen_ok = True
        allergen_reason = "No allergen exclusions active"
    checks.append({
        "rule": "allergen",
        "passed": allergen_ok,
        "reason": allergen_reason,
    })

    # 3. Budget check (exact bill with 5% tax + Rs 25 delivery)
    total_paise = calculate_bill(dish.price_paise * max(1, quantity)).total_paise
    if budget_paise is not None:
        budget_ok = total_paise <= budget_paise
        diff = total_paise - budget_paise
        budget_reason = (
            f"Within ₹{budget_paise / 100:.0f} budget (total ₹{total_paise / 100:.2f})"
            if budget_ok
            else f"Exceeds ₹{budget_paise / 100:.0f} budget by ₹{diff / 100:.2f}"
        )
    else:
        budget_ok = True
        budget_reason = f"Estimated total ₹{total_paise / 100:.2f}"
    checks.append({
        "rule": "budget",
        "passed": budget_ok,
        "reason": budget_reason,
    })

    # 4. Spice check
    if spice == "mild":
        spice_ok = dish.spice_level <= 2
        spice_reason = f"Spice {dish.spice_level}/5 (mild)" if spice_ok else f"Spice {dish.spice_level}/5 exceeds mild (≤2)"
    elif spice == "spicy":
        spice_ok = dish.spice_level >= 3
        spice_reason = f"Spice {dish.spice_level}/5 (spicy)" if spice_ok else f"Spice {dish.spice_level}/5 below spicy (≥3)"
    else:
        spice_ok = True
        spice_reason = f"Spice {dish.spice_level}/5"
    checks.append({
        "rule": "spice",
        "passed": spice_ok,
        "reason": spice_reason,
    })

    # 5. Restaurant availability check
    is_open = bool(dish.restaurant.is_open) if dish.restaurant else True
    checks.append({
        "rule": "availability",
        "passed": is_open,
        "reason": "Restaurant is open" if is_open else "Restaurant is closed",
    })

    all_passed = all(c["passed"] for c in checks)
    status = "safe" if all_passed else ("substituted" if alternative else "blocked")

    return {
        "dish_id": dish.id,
        "dish_name": dish.name,
        "restaurant_name": dish.restaurant.name if dish.restaurant else "",
        "price_paise": dish.price_paise,
        "status": status,
        "checks": checks,
        "alternative": alternative,
    }


def build_safety_trace(
    session: Session,
    *,
    city: Optional[str] = None,
    restaurant_id: Optional[str] = None,
    diet: str = "nonveg",
    allergens: Optional[Iterable[str]] = None,
    budget_paise: Optional[int] = None,
    spice: Optional[str] = None,
    quantity: int = 1,
    limit: int = 12,
    search: Optional[str] = None,
    alternative: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Evaluate a sample of candidate dishes and summarize safe/blocked/substituted counts."""
    norm_diet = validate_diet(diet)
    norm_allergens = validate_allergens(allergens)

    stmt = (
        select(Dish)
        .options(selectinload(Dish.allergens), selectinload(Dish.restaurant))
        .limit(limit)
    )
    if restaurant_id:
        stmt = stmt.where(Dish.restaurant_id == restaurant_id)
    if search:
        stmt = stmt.where(Dish.name.ilike(f"%{search.strip()}%"))

    dishes = list(session.scalars(stmt))
    items = [
        validate_dish_trace(
            d,
            diet=norm_diet,
            forbidden_allergens=norm_allergens,
            budget_paise=budget_paise,
            spice=spice,
            quantity=quantity,
            alternative=(
                {
                    "dish_id": alternative["id"],
                    "dish_name": alternative["name"],
                    "price_paise": alternative["price_paise"],
                    "status": "safe",
                }
                if alternative and not (
                    dish_matches_diet(d, norm_diet)
                    and (not norm_allergens or (d.allergens_known and not ({da.allergen for da in d.allergens} & norm_allergens)))
                )
                else None
            ),
        )
        for d in dishes
    ]

    safe_count = sum(1 for i in items if i["status"] == "safe")
    blocked_count = sum(1 for i in items if i["status"] == "blocked")
    substituted_count = sum(1 for i in items if i["status"] == "substituted")

    return {
        "evaluated_count": len(items),
        "safe_count": safe_count,
        "blocked_count": blocked_count,
        "substituted_count": substituted_count,
        "items": items,
    }

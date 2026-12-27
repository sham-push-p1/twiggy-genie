"""Budget-aware group meal planner respecting every person's diet and allergens.

Finds a single open restaurant where every person gets a safe dish and the exact
order bill (subtotal + 5% tax half-up + Rs 25 delivery) fits within total_budget_paise.
Explains trade-offs clearly when picking cheaper dishes or when budget is exceeded.
"""
from collections import defaultdict
from dataclasses import dataclass
from typing import Any, Iterable, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.db.models import Dish, Restaurant
from app.services.billing import calculate_bill
from app.services.errors import ErrorCode, ServiceError
from app.services.filters import (
    dish_matches_diet,
    safe_dish_summary,
    safe_restaurant_summary,
    validate_allergens,
    validate_diet,
)


@dataclass
class PersonConstraint:
    name: str
    diet: str
    allergens: set[str]


def _parse_people(people_raw: list[dict[str, Any]]) -> list[PersonConstraint]:
    if not people_raw:
        raise ServiceError(ErrorCode.UNSUPPORTED_CONSTRAINT, "At least one person is required for meal planning")
    parsed: list[PersonConstraint] = []
    for idx, p in enumerate(people_raw, start=1):
        name = str(p.get("name") or f"Person {idx}").strip()
        diet = validate_diet(str(p.get("diet") or "nonveg"))
        allergens = validate_allergens(p.get("allergens") or [])
        parsed.append(PersonConstraint(name=name, diet=diet, allergens=allergens))
    return parsed


def _eligible_dishes_for_person(dishes: list[Dish], person: PersonConstraint) -> list[Dish]:
    eligible: list[Dish] = []
    for d in dishes:
        if not dish_matches_diet(d, person.diet):
            continue
        if person.allergens:
            if not d.allergens_known:
                continue
            dish_allergens = {da.allergen for da in d.allergens}
            if dish_allergens & person.allergens:
                continue
        eligible.append(d)
    return eligible


def _format_rupees(paise: int) -> str:
    return f"₹{paise / 100:.2f}"


def plan_group_meal(
    session: Session,
    *,
    total_budget_paise: int,
    people: list[dict[str, Any]],
    city: Optional[str] = None,
    restaurant_id: Optional[str] = None,
    spice: Optional[str] = None,
) -> dict[str, Any]:
    if total_budget_paise <= 0:
        raise ServiceError(ErrorCode.UNSUPPORTED_CONSTRAINT, "total_budget_paise must be positive")

    norm_people = _parse_people(people)
    norm_spice: Optional[str] = None
    if spice and spice.strip():
        norm_spice = spice.strip().lower()
        if norm_spice not in ("mild", "spicy"):
            raise ServiceError(ErrorCode.UNSUPPORTED_CONSTRAINT, f"Unsupported spice filter: {spice!r}")

    stmt = (
        select(Dish)
        .join(Restaurant, Dish.restaurant_id == Restaurant.id)
        .options(selectinload(Dish.allergens), selectinload(Dish.restaurant))
        .where(Restaurant.is_open.is_(True))
    )
    if city:
        stmt = stmt.where(Restaurant.city == city)
    if restaurant_id:
        stmt = stmt.where(Dish.restaurant_id == restaurant_id)
    if norm_spice == "mild":
        stmt = stmt.where(Dish.spice_level <= 2)
    elif norm_spice == "spicy":
        stmt = stmt.where(Dish.spice_level >= 3)

    by_restaurant: dict[str, list[Dish]] = defaultdict(list)
    restaurants: dict[str, Restaurant] = {}
    for d in session.scalars(stmt):
        by_restaurant[d.restaurant_id].append(d)
        restaurants[d.restaurant_id] = d.restaurant

    best_fit: Optional[dict[str, Any]] = None
    best_cheapest_over: Optional[dict[str, Any]] = None

    for rid, r_dishes in by_restaurant.items():
        per_person_options: list[list[Dish]] = []
        feasible = True
        for person in norm_people:
            opts = _eligible_dishes_for_person(r_dishes, person)
            if not opts:
                feasible = False
                break
            per_person_options.append(opts)
        if not feasible:
            continue

        # Start with cheapest safe dish for each person to check budget feasibility.
        cheapest_picks = [min(opts, key=lambda d: (d.price_paise, -d.rating)) for opts in per_person_options]
        cheapest_subtotal = sum(d.price_paise for d in cheapest_picks)
        cheapest_bill = calculate_bill(cheapest_subtotal)

        if cheapest_bill.total_paise > total_budget_paise:
            if best_cheapest_over is None or cheapest_bill.total_paise < best_cheapest_over["bill"]["total_paise"]:
                best_cheapest_over = {
                    "restaurant": safe_restaurant_summary(restaurants[rid]),
                    "picks": cheapest_picks,
                    "bill": cheapest_bill.to_dict(),
                }
            continue

        # Track highest-rated pick to explain trade-offs when we stay under budget.
        ideal_picks = [max(opts, key=lambda d: (d.rating, -d.price_paise)) for opts in per_person_options]
        ideal_bill = calculate_bill(sum(d.price_paise for d in ideal_picks))

        current_picks = list(cheapest_picks)
        # Upgrade picks one step at a time while staying within total_budget_paise, maximizing rating gain per rupee.
        while True:
            best_upgrade: Optional[tuple[float, int, Dish]] = None
            current_subtotal = sum(d.price_paise for d in current_picks)
            for idx, opts in enumerate(per_person_options):
                cur = current_picks[idx]
                for cand in opts:
                    if cand.price_paise <= cur.price_paise and cand.rating <= cur.rating:
                        continue
                    if cand.id == cur.id:
                        continue
                    new_sub = current_subtotal - cur.price_paise + cand.price_paise
                    if calculate_bill(new_sub).total_paise > total_budget_paise:
                        continue
                    gain = cand.rating - cur.rating
                    if gain < 0:
                        continue
                    cost_diff = max(1, cand.price_paise - cur.price_paise)
                    score = (gain / cost_diff) if cand.price_paise > cur.price_paise else gain + 100.0
                    if best_upgrade is None or score > best_upgrade[0]:
                        best_upgrade = (score, idx, cand)
            if best_upgrade is None:
                break
            _, up_idx, up_dish = best_upgrade
            current_picks[up_idx] = up_dish

        final_subtotal = sum(d.price_paise for d in current_picks)
        final_bill = calculate_bill(final_subtotal)
        avg_rating = sum(d.rating for d in current_picks) / len(current_picks)

        trade_offs: list[str] = []
        headroom = total_budget_paise - final_bill.total_paise
        trade_offs.append(
            f"Fits within {_format_rupees(total_budget_paise)} with {_format_rupees(headroom)} remaining (includes 5% tax + ₹25 delivery)."
        )
        for person, picked, ideal in zip(norm_people, current_picks, ideal_picks):
            if picked.id != ideal.id:
                trade_offs.append(
                    f"{person.name}: chose {picked.name} ({_format_rupees(picked.price_paise)}, ★{picked.rating}) "
                    f"instead of top-rated {ideal.name} ({_format_rupees(ideal.price_paise)}, ★{ideal.rating}) to stay under budget."
                )
        if ideal_bill.total_paise <= total_budget_paise:
            trade_offs.append("Budget allowed the highest-rated safe dish for every person.")

        candidate = {
            "restaurant": safe_restaurant_summary(restaurants[rid]),
            "avg_rating": round(avg_rating, 2),
            "bill": final_bill.to_dict(),
            "budget_paise": total_budget_paise,
            "headroom_paise": headroom,
            "requires_high_value_ack": final_bill.total_paise > 200000,
            "assignments": [
                {
                    "person_name": person.name,
                    "diet": person.diet,
                    "allergens": sorted(person.allergens),
                    "dish": safe_dish_summary(picked, [da.allergen for da in picked.allergens]),
                }
                for person, picked in zip(norm_people, current_picks)
            ],
            "trade_offs": trade_offs,
        }
        if best_fit is None or (candidate["avg_rating"], -candidate["bill"]["total_paise"]) > (
            best_fit["avg_rating"], -best_fit["bill"]["total_paise"]
        ):
            best_fit = candidate

    if best_fit is not None:
        return best_fit

    if best_cheapest_over is not None:
        diff = best_cheapest_over["bill"]["total_paise"] - total_budget_paise
        raise ServiceError(
            ErrorCode.BUDGET_EXCEEDED,
            (
                f"Cheapest safe group order for {len(norm_people)} people at "
                f"{best_cheapest_over['restaurant']['name']} is {_format_rupees(best_cheapest_over['bill']['total_paise'])}, "
                f"which exceeds {_format_rupees(total_budget_paise)} by {_format_rupees(diff)}."
            ),
            details={
                "total_paise": best_cheapest_over["bill"]["total_paise"],
                "budget_paise": total_budget_paise,
                "difference_paise": diff,
                "per_person_budget_hint_paise": (best_cheapest_over["bill"]["total_paise"] + len(norm_people) - 1) // len(norm_people),
                "closest_restaurant": best_cheapest_over["restaurant"],
            },
        )

    raise ServiceError(
        ErrorCode.NOT_FOUND,
        "No open restaurant can safely satisfy every person's diet and allergen constraints together.",
    )

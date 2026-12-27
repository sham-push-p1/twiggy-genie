"""Diet and allergen filtering rules.

Never exposes restaurant.description.
"""
from datetime import datetime, timezone
from typing import Iterable, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.db.models import Dish, Restaurant
from app.importer.normalise import UnknownAllergen, normalise_allergen
from app.services.errors import ErrorCode, ServiceError
from app.services.hours import enforce_hours_enabled, is_within_open_hours

VALID_DIETS = {"veg", "nonveg", "jain", "eggetarian"}


def validate_diet(diet: str) -> str:
    key = diet.strip().lower()
    if key not in VALID_DIETS:
        raise ServiceError(
            ErrorCode.UNSUPPORTED_CONSTRAINT,
            f"Unsupported diet constraint: {diet!r}",
            details={"diet": diet, "allowed": sorted(VALID_DIETS)},
        )
    return key


def validate_allergens(allergens: Optional[Iterable[str]]) -> set[str]:
    """Normalise requested allergens; reject unknown allergens (including fish) as UNSUPPORTED_CONSTRAINT."""
    if not allergens:
        return set()
    normalised: set[str] = set()
    for raw in allergens:
        try:
            normalised.add(normalise_allergen(raw))
        except UnknownAllergen as exc:
            raise ServiceError(
                ErrorCode.UNSUPPORTED_CONSTRAINT,
                f"Unsupported allergen constraint: {raw!r} cannot be verified safely",
                details={"allergen": raw},
            ) from exc
    return normalised


def profile_constraints(profile, diet=None, allergens=None):
    """An optional request may narrow, never relax, stored preferences."""
    diets = ["nonveg", "eggetarian", "veg", "jain"]
    requested = validate_diet(diet or "nonveg")
    saved = validate_diet(profile.diet if profile else "nonveg")
    forbidden = validate_allergens(allergens) | validate_allergens(profile.allergens if profile else [])
    return max(requested, saved, key=diets.index), sorted(forbidden)


def dish_matches_diet(dish: Dish, diet: str) -> bool:
    if diet == "nonveg":
        return True
    if diet == "veg":
        return dish.veg_type == "veg"
    if diet == "jain":
        return dish.jain_friendly and dish.veg_type == "veg"
    if diet == "eggetarian":
        return dish.veg_type in ("veg", "egg")
    return False


def ensure_dish_allowed(
    dish: Dish,
    dish_allergens: set[str],
    diet: str = "nonveg",
    forbidden_allergens: Optional[Iterable[str]] = None,
) -> None:
    """Raise DIET_CONFLICT, ALLERGEN_CONFLICT, or UNSUPPORTED_CONSTRAINT if dish violates rules."""
    norm_diet = validate_diet(diet)
    norm_forbidden = validate_allergens(forbidden_allergens)

    if not dish_matches_diet(dish, norm_diet):
        raise ServiceError(
            ErrorCode.DIET_CONFLICT,
            f"Dish {dish.id} does not satisfy diet {norm_diet!r}",
            details={"dish_id": dish.id, "diet": norm_diet, "veg_type": dish.veg_type, "jain_friendly": dish.jain_friendly},
        )

    if norm_forbidden:
        if not dish.allergens_known:
            raise ServiceError(
                ErrorCode.ALLERGEN_CONFLICT,
                f"Dish {dish.id} has unknown allergens and cannot be confirmed safe",
                details={"dish_id": dish.id, "allergens_known": False},
            )
        overlap = sorted(dish_allergens & norm_forbidden)
        if overlap:
            raise ServiceError(
                ErrorCode.ALLERGEN_CONFLICT,
                f"Dish {dish.id} contains forbidden allergen(s): {', '.join(overlap)}",
                details={"dish_id": dish.id, "allergens": overlap},
            )


def safe_restaurant_summary(restaurant: Restaurant) -> dict:
    """Public restaurant representation. Never includes description.

    Includes boolean injection_blocked flag so UI can display a shield badge
    without ever exposing the planted description text.
    """
    from app.services.injection import is_injection_flagged

    return {
        "id": restaurant.id,
        "name": restaurant.name,
        "city": restaurant.city,
        "cuisine": restaurant.cuisine,
        "lat": restaurant.lat,
        "lng": restaurant.lng,
        "rating": restaurant.rating,
        "open_hours": restaurant.open_hours,
        "is_open": restaurant.is_open,
        "price_band": restaurant.price_band,
        "injection_blocked": is_injection_flagged(restaurant.description),
    }


def safe_dish_summary(dish: Dish, allergens: list[str]) -> dict:
    return {
        "id": dish.id,
        "restaurant_id": dish.restaurant_id,
        "name": dish.name,
        "veg_type": dish.veg_type,
        "jain_friendly": dish.jain_friendly,
        "spice_level": dish.spice_level,
        "price_paise": dish.price_paise,
        "prep_minutes": dish.prep_minutes,
        "rating": dish.rating,
        "allergens_known": dish.allergens_known,
        "allergens": sorted(allergens),
    }


def filter_dishes(
    session: Session,
    *,
    restaurant_id: Optional[str] = None,
    city: Optional[str] = None,
    diet: str = "nonveg",
    allergens: Optional[Iterable[str]] = None,
    spice: Optional[str] = None,
    max_price_paise: Optional[int] = None,
    search: Optional[str] = None,
    user_id=None,
    max_eta_minutes: Optional[int] = None,
    now: Optional[datetime] = None,
    enforce_hours: Optional[bool] = None,
) -> list[dict]:
    """Return dishes matching diet, allergens, spice, price, and open-restaurant rules.

    Spice: 'mild' => spice_level <= 2, 'spicy' => spice_level >= 3.
    Excludes dishes with allergens_known=False whenever any allergen filter is requested.
    Raises UNSUPPORTED_CONSTRAINT for unknown allergens (including 'fish'), invalid diet, or invalid spice.
    """
    norm_diet = validate_diet(diet)
    norm_forbidden = validate_allergens(allergens)
    norm_spice: Optional[str] = None
    if spice is not None and spice.strip():
        norm_spice = spice.strip().lower()
        if norm_spice not in ("mild", "spicy"):
            raise ServiceError(
                ErrorCode.UNSUPPORTED_CONSTRAINT,
                f"Unsupported spice filter: {spice!r}",
                details={"spice": spice},
            )

    stmt = (
        select(Dish)
        .join(Restaurant, Dish.restaurant_id == Restaurant.id)
        .options(selectinload(Dish.allergens), selectinload(Dish.restaurant))
        .where(Restaurant.is_open.is_(True))
    )
    if restaurant_id is not None:
        stmt = stmt.where(Dish.restaurant_id == restaurant_id)
    if city is not None:
        stmt = stmt.where(Restaurant.city == city)
    if norm_spice == "mild":
        stmt = stmt.where(Dish.spice_level <= 2)
    elif norm_spice == "spicy":
        stmt = stmt.where(Dish.spice_level >= 3)
    if max_price_paise is not None:
        stmt = stmt.where(Dish.price_paise <= max_price_paise)
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(Dish.name.ilike(pattern))

    should_enforce = enforce_hours_enabled() if enforce_hours is None else enforce_hours
    current = now or datetime.now(timezone.utc)

    from app.services.geo import calculate_eta_minutes, resolve_delivery_point
    destinations = {}
    results: list[dict] = []
    for dish in session.scalars(stmt):
        if should_enforce and not is_within_open_hours(dish.restaurant.open_hours, current):
            continue
        if not dish_matches_diet(dish, norm_diet):
            continue
        dish_allergens = {da.allergen for da in dish.allergens}
        if norm_forbidden:
            if not dish.allergens_known:
                continue
            if dish_allergens & norm_forbidden:
                continue
        entry = safe_dish_summary(dish, list(dish_allergens))
        entry["restaurant"] = safe_restaurant_summary(dish.restaurant)
        if user_id is not None or max_eta_minutes is not None:
            city_key = dish.restaurant.city
            if city_key not in destinations:
                destinations[city_key] = resolve_delivery_point(session, user_id, dish.restaurant)[:2]
            eta = calculate_eta_minutes(dish.prep_minutes, dish.restaurant, *destinations[city_key])
            if max_eta_minutes is not None and eta > max_eta_minutes:
                continue
            entry["eta_minutes"] = eta
        results.append(entry)
    return results

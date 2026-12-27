"""Import restaurants.json and dishes.json into PostgreSQL.

Usage:
    python -m app.importer.load_dataset --data-dir data

Rules:
- Money is converted from rupees to paise (x100).
- Allergen aliases are normalised; unknown allergen names reject the dish.
- A dish with a missing 'allergens' field is rejected, never stored as safe.
- Dishes referencing an unknown restaurant are rejected.
- Re-running is safe: existing rows are updated, not duplicated.
- Rejections are printed with the record id and reason. The run exits non-zero
  if any record was rejected, so problems are never silent.
"""
import argparse
import json
import os
import sys
from pathlib import Path

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.db.models import Dish, DishAllergen, Restaurant
from app.importer.normalise import UnknownAllergen, normalise_allergen
from app.services.injection import detect_injections

EXPECTED_RESTAURANTS = 120
EXPECTED_DISHES = 3000


def _restaurant_row(r: dict) -> Restaurant:
    return Restaurant(
        id=r["id"],
        name=r["name"],
        city=r["city"],
        cuisine=r["cuisine"],
        description=r.get("description", ""),
        lat=float(r["lat"]),
        lng=float(r["lng"]),
        rating=float(r["rating"]),
        open_hours=r["open_hours"],
        is_open=bool(r["is_open"]),
        price_band=int(r["price_band"]),
    )


def _dish_validate(d: dict, restaurant_ids: set[str]):
    """Return (allergen_list, None) if valid, or (None, reason) if the dish must be rejected."""
    if "allergens" not in d or not isinstance(d["allergens"], list):
        return None, "missing or invalid 'allergens' field"
    if d.get("restaurant_id") not in restaurant_ids:
        return None, f"unknown restaurant_id {d.get('restaurant_id')!r}"
    try:
        normalised = sorted({normalise_allergen(a) for a in d["allergens"]})
    except UnknownAllergen as exc:
        return None, str(exc)
    return normalised, None


def _dish_row(d: dict) -> Dish:
    return Dish(
        id=d["id"],
        restaurant_id=d["restaurant_id"],
        name=d["name"],
        veg_type=d["veg_type"],
        jain_friendly=bool(d["jain_friendly"]),
        spice_level=int(d["spice_level"]),
        price_paise=int(d["price"]) * 100,
        prep_minutes=int(d["prep_minutes"]),
        rating=float(d["rating"]),
        allergens_known=True,
    )


def load(data_dir: Path, database_url: str) -> int:
    restaurants_raw = json.loads((data_dir / "restaurants.json").read_text(encoding="utf-8"))
    dishes_raw = json.loads((data_dir / "dishes.json").read_text(encoding="utf-8"))

    errors: list[str] = []
    blocked_injections: list[str] = []
    engine = create_engine(database_url)

    with Session(engine) as session:
        for r in restaurants_raw:
            matches = detect_injections(r.get("description", ""))
            if matches:
                labels = ", ".join(m["label"] for m in matches)
                blocked_injections.append(f"{r['id']} ({r['name']}): {labels}")
            session.merge(_restaurant_row(r))
        session.flush()
        restaurant_ids = set(session.scalars(select(Restaurant.id)))

        accepted = 0
        for d in dishes_raw:
            allergens, reason = _dish_validate(d, restaurant_ids)
            if reason:
                errors.append(f"{d.get('id', '?')}: {reason}")
                continue
            session.merge(_dish_row(d))
            session.flush()
            session.query(DishAllergen).filter(DishAllergen.dish_id == d["id"]).delete()
            for a in allergens:
                session.add(DishAllergen(dish_id=d["id"], allergen=a))
            accepted += 1

        session.commit()

    print(f"restaurants loaded: {len(restaurants_raw)} (expected {EXPECTED_RESTAURANTS})")
    print(f"injections blocked: {len(blocked_injections)}")
    for b in blocked_injections:
        print(f"  BLOCKED INJECTION {b}")
    print(f"dishes accepted:    {accepted} (expected {EXPECTED_DISHES})")
    print(f"dishes rejected:    {len(errors)}")
    for e in errors:
        print(f"  REJECTED {e}")

    if len(restaurants_raw) != EXPECTED_RESTAURANTS or len(dishes_raw) != EXPECTED_DISHES:
        print("WARNING: record counts differ from the dataset README. Check the files.")
    return 1 if errors else 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Load Twiggy Genie dataset")
    parser.add_argument("--data-dir", default="data", type=Path)
    args = parser.parse_args()
    url = os.environ.get("DATABASE_URL")
    if not url:
        print("DATABASE_URL is not set", file=sys.stderr)
        return 2
    return load(args.data_dir, url)


if __name__ == "__main__":
    sys.exit(main())

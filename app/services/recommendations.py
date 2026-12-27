"""Weather and time-of-day contextual food suggestions.

- Uses Open-Meteo (free, no API key) for live city weather.
- Never guesses or fabricates weather when the API call fails.
- Every suggested dish is filtered through filter_dishes() so diet,
  allergen, and open-restaurant guardrails are strictly enforced.
"""
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable, Optional

import httpx
from sqlalchemy.orm import Session

from app.services.filters import filter_dishes

IST = timezone(timedelta(hours=5, minutes=30))

CITY_COORDS: dict[str, tuple[float, float]] = {
    "Bengaluru": (12.9716, 77.5946),
    "Chennai": (13.0827, 80.2707),
    "Delhi": (28.6139, 77.2090),
    "Hyderabad": (17.3850, 78.4867),
    "Mumbai": (19.0760, 72.8777),
    "Pune": (18.5204, 73.8567),
}

# WMO weather codes indicating rain / drizzle / showers / thunderstorm
_RAIN_CODES = {
    51, 53, 55, 56, 57,
    61, 63, 65, 66, 67,
    80, 81, 82, 95, 96, 99,
}

_WARM_KEYWORDS = (
    "biryani", "soup", "chai", "tea", "masala", "khichdi", "curry", "pakora",
    "bhaji", "samosa", "noodle", "ramen", "dal", "paratha", "roti", "nihari",
    "korma", "tikka", "pulao", "halwa", "gulab",
)

_LIGHT_KEYWORDS = (
    "salad", "curd", "raita", "lassi", "juice", "shake", "smoothie", "idli",
    "upma", "poha", "fruit", "ice cream", "kulfi", "falooda", "buttermilk",
    "chaas", "lemon", "coconut", "steamed", "bowl",
)

_MEAL_KEYWORDS: dict[str, tuple[str, ...]] = {
    "breakfast": ("idli", "dosa", "upma", "poha", "paratha", "chai", "coffee", "uttapam", "vada", "pongal"),
    "lunch": ("biryani", "thali", "rice", "curry", "dal", "roti", "pulao", "bowl", "paneer", "meals"),
    "snacks": ("chaat", "samosa", "pakora", "sandwich", "momos", "vada", "chai", "coffee", "fries", "kulfi", "cake"),
    "dinner": ("biryani", "curry", "tikka", "naan", "roti", "noodle", "khichdi", "dosa", "thali", "korma"),
}


def get_time_of_day(now: Optional[datetime] = None) -> dict[str, str]:
    """Return IST meal period and human label."""
    current = (now or datetime.now(IST)).astimezone(IST)
    minutes = current.hour * 60 + current.minute
    if 5 * 60 <= minutes < 11 * 60 + 30:
        return {"period": "breakfast", "label": "Morning picks"}
    if 11 * 60 + 30 <= minutes < 16 * 60:
        return {"period": "lunch", "label": "Lunch favorites"}
    if 16 * 60 <= minutes < 19 * 60:
        return {"period": "snacks", "label": "Evening snacks"}
    return {"period": "dinner", "label": "Dinner picks"}


def fetch_city_weather(city: str) -> Optional[dict[str, Any]]:
    """Fetch live weather for a supported city from Open-Meteo.

    Returns None when the city is unknown or the external API fails; never guesses.
    """
    coords = CITY_COORDS.get(city)
    if coords is None:
        return None
    lat, lng = coords
    url = (
        f"https://api.open-meteo.com/v1/forecast"
        f"?latitude={lat}&longitude={lng}"
        f"&current=temperature_2m,weather_code,precipitation"
    )
    try:
        resp = httpx.get(url, timeout=3.5)
        if resp.status_code != 200:
            return None
        current = resp.json().get("current") or {}
        temp = current.get("temperature_2m")
        code = current.get("weather_code")
        precip = float(current.get("precipitation") or 0.0)
        if temp is None or code is None:
            return None
        temp_f = float(temp)
        code_i = int(code)
        if code_i in _RAIN_CODES or precip > 0.2:
            condition = "rain"
        elif temp_f >= 31.0:
            condition = "hot"
        else:
            condition = "pleasant"
        return {
            "temperature_c": round(temp_f, 1),
            "weather_code": code_i,
            "precipitation_mm": round(precip, 1),
            "condition": condition,
            "source": "open-meteo",
        }
    except Exception:
        return None


def _score_dish(dish: dict[str, Any], condition: Optional[str], period: str) -> tuple[float, list[str]]:
    name_l = dish["name"].lower()
    spice = int(dish.get("spice_level") or 0)
    rating = float(dish.get("rating") or 0.0)
    score = rating
    tags: list[str] = []

    if condition == "rain":
        if any(k in name_l for k in _WARM_KEYWORDS) or spice >= 2:
            score += 3.0
            tags.append("Warm & comforting for rain")
    elif condition == "hot":
        if any(k in name_l for k in _LIGHT_KEYWORDS) or spice <= 2:
            score += 3.0
            tags.append("Light & cooling for warm weather")

    if any(k in name_l for k in _MEAL_KEYWORDS.get(period, ())):
        score += 1.5
        tags.append(f"Great for {period}")

    return score, tags


def get_contextual_suggestions(
    session: Session,
    *,
    city: str = "Bengaluru",
    diet: str = "nonveg",
    allergens: Optional[Iterable[str]] = None,
    max_price_paise: Optional[int] = None,
    limit: int = 4,
    now: Optional[datetime] = None,
) -> dict[str, Any]:
    """Return safe, diet/allergen-filtered dishes ranked by live weather and time of day."""
    safe_dishes = filter_dishes(
        session,
        city=city,
        diet=diet,
        allergens=allergens,
        max_price_paise=max_price_paise,
        now=now,
    )
    tod = get_time_of_day(now)
    weather = fetch_city_weather(city)
    condition = weather["condition"] if weather else None

    scored: list[tuple[float, dict[str, Any]]] = []
    for d in safe_dishes:
        s, tags = _score_dish(d, condition, tod["period"])
        enriched = dict(d)
        enriched["suggestion_reasons"] = tags or [tod["label"]]
        scored.append((s, enriched))

    scored.sort(key=lambda item: (-item[0], item[1]["price_paise"]))
    # The image lookup uses the base name, shared by all sizes and restaurants.
    picks = []
    seen = set()
    for _, dish in scored:
        base = dish["name"].partition("(")[0].strip().casefold()
        if base in seen:
            continue
        seen.add(base)
        picks.append(dish)
        if len(picks) >= max(1, min(limit, 12)):
            break

    if weather is None:
        reason = f"{tod['label']} in {city} (live weather unavailable; showing time-of-day picks)"
    elif condition == "rain":
        reason = f"Rainy in {city} ({weather['temperature_c']}°C) — warm, comforting {tod['period']} picks"
    elif condition == "hot":
        reason = f"Warm in {city} ({weather['temperature_c']}°C) — light, cooling {tod['period']} picks"
    else:
        reason = f"{weather['temperature_c']}°C in {city} — {tod['label'].lower()}"

    return {
        "city": city,
        "diet": diet,
        "time_of_day": tod,
        "weather_available": weather is not None,
        "weather": weather,
        "reason": reason,
        "dishes": picks,
    }

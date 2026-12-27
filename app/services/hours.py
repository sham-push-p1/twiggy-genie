"""Restaurant open status and optional opening-hours enforcement."""
import os
from datetime import datetime, time, timezone, timedelta
from typing import Optional

from app.db.models import Restaurant
from app.services.errors import ErrorCode, ServiceError


def enforce_hours_enabled() -> bool:
    return os.environ.get("ENFORCE_HOURS", "false").strip().lower() == "true"


def _parse_hhmm(value: str) -> time:
    parts = value.strip().split(":")
    if len(parts) != 2:
        raise ValueError(f"invalid time format: {value!r}")
    return time(hour=int(parts[0]), minute=int(parts[1]))


def is_within_open_hours(open_hours: str, now: datetime) -> bool:
    """Return True if now falls inside 'HH:MM-HH:MM' (supports overnight ranges)."""
    start_s, end_s = open_hours.strip().split("-", 1)
    start_t = _parse_hhmm(start_s)
    end_t = _parse_hhmm(end_s)
    if now.tzinfo:
        now = now.astimezone(timezone(timedelta(hours=5, minutes=30)))
    current_t = now.time()

    if start_t <= end_t:
        return start_t <= current_t < end_t
    # Overnight range, e.g. 18:00-02:00
    return current_t >= start_t or current_t < end_t


def ensure_restaurant_open(
    restaurant: Restaurant,
    now: Optional[datetime] = None,
    enforce_hours: Optional[bool] = None,
) -> None:
    """Always enforce is_open; enforce open_hours only when ENFORCE_HOURS=true."""
    if not restaurant.is_open:
        raise ServiceError(
            ErrorCode.RESTAURANT_CLOSED,
            f"Restaurant {restaurant.id} is closed",
            details={"restaurant_id": restaurant.id, "reason": "is_open_false"},
        )

    should_enforce = enforce_hours_enabled() if enforce_hours is None else enforce_hours
    if not should_enforce:
        return

    current = now or datetime.now(timezone.utc)
    if not is_within_open_hours(restaurant.open_hours, current):
        raise ServiceError(
            ErrorCode.RESTAURANT_CLOSED,
            f"Restaurant {restaurant.id} is outside opening hours ({restaurant.open_hours})",
            details={
                "restaurant_id": restaurant.id,
                "reason": "outside_hours",
                "open_hours": restaurant.open_hours,
            },
        )

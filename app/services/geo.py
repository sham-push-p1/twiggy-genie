"""Straight-line distance and delivery ETA helpers (read-only address lookup)."""
import math
import uuid
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import Address, Restaurant, UserPreference

EARTH_RADIUS_KM = 6371.0
MINUTES_PER_KM = 3.0  # 20 km/h


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Return great-circle straight-line distance between two lat/lng points in km."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return EARTH_RADIUS_KM * c


def city_centroid(session: Session, city: str) -> tuple[float, float]:
    """Return mean (lat, lng) of restaurants in the given city."""
    row = session.execute(
        select(func.avg(Restaurant.lat), func.avg(Restaurant.lng)).where(Restaurant.city == city)
    ).one()
    if row[0] is None or row[1] is None:
        return (12.9716, 77.5946)
    return (float(row[0]), float(row[1]))


def resolve_delivery_point(
    session: Session,
    user_id: uuid.UUID,
    restaurant: Restaurant,
) -> tuple[float, float, dict]:
    """Use user's saved default address, else the restaurant city's centroid.

    Read-only: never modifies any delivery address.
    """
    label = session.scalar(select(UserPreference.value).filter_by(user_id=user_id, key="delivery_address"))
    addr = session.scalar(
        select(Address)
        .where(Address.user_id == user_id)
        .order_by(Address.is_default.desc())
        .limit(1)
    )
    if addr is not None:
        return (
            float(addr.lat),
            float(addr.lng),
            {
                "id": str(addr.id),
                "label": label or addr.label,
                "lat": addr.lat,
                "lng": addr.lng,
                "source": "saved_address",
            },
        )
    clat, clng = city_centroid(session, restaurant.city)
    return (
        clat,
        clng,
        {
            "label": label or f"{restaurant.city} centroid",
            "lat": round(clat, 6),
            "lng": round(clng, 6),
            "source": "city_centroid",
        },
    )


def calculate_eta_minutes(
    max_prep_minutes: int,
    restaurant: Restaurant,
    dest_lat: float,
    dest_lng: float,
) -> int:
    """ETA = longest prep_minutes + straight-line km * 3 minutes (20 km/h)."""
    distance_km = haversine_km(restaurant.lat, restaurant.lng, dest_lat, dest_lng)
    travel_minutes = math.ceil(distance_km * MINUTES_PER_KM)
    return int(max_prep_minutes) + travel_minutes

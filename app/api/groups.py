"""Authenticated link sharing with explicit host acceptance and a two-hour lifetime."""
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.api.auth import get_current_user
from app.db.models import GroupBasket, Restaurant, User, UserProfile
from app.db.session import get_db
from app.services.cart import add_to_cart
from app.services.errors import ErrorCode, ServiceError
from app.services.filters import filter_dishes, profile_constraints
from app.services.hours import ensure_restaurant_open

router = APIRouter(prefix="/groups")


def load(db, group_id, lock=False):
    query = select(GroupBasket).where(GroupBasket.id == group_id, GroupBasket.expires_at > datetime.now(timezone.utc))
    group = db.scalar(query.with_for_update() if lock else query)
    if not group:
        raise ServiceError(ErrorCode.NOT_FOUND, "This invitation has closed or expired.")
    return group


def menu(db, group, user):
    owner = db.get(UserProfile, group.owner_id)
    guest = db.get(UserProfile, user.id)
    diet, allergens = profile_constraints(owner, guest.diet if guest else None, guest.allergens if guest else [])
    return filter_dishes(db, restaurant_id=group.restaurant_id, diet=diet, allergens=allergens)


@router.post("/new/{restaurant_id}")
def create(restaurant_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    restaurant = db.get(Restaurant, restaurant_id)
    if not restaurant:
        raise ServiceError(ErrorCode.NOT_FOUND, "Restaurant unavailable")
    ensure_restaurant_open(restaurant)
    now = datetime.now(timezone.utc)
    db.execute(delete(GroupBasket).where(GroupBasket.expires_at <= now))
    group = GroupBasket(owner_id=user.id, restaurant_id=restaurant.id, expires_at=now + timedelta(hours=2))
    db.add(group)
    db.commit()
    return {"id": str(group.id)}


@router.get("/{group_id}")
def read_group(group_id: UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    group = load(db, group_id)
    return {"host": group.owner_id == user.id, "restaurant": db.get(Restaurant, group.restaurant_id).name,
            "items": group.items, "menu": menu(db, group, user), "expires": group.expires_at}


@router.post("/{group_id}/items/{dish_id}")
def contribute(group_id: UUID, dish_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    group = load(db, group_id, True)
    dish = next((d for d in menu(db, group, user) if d["id"] == dish_id), None)
    if not dish or len(group.items) >= 30:
        raise ServiceError(ErrorCode.UNSUPPORTED_CONSTRAINT, "Dish unavailable or group basket full.")
    group.items = [*group.items, {k: dish[k] for k in ("id", "name", "price_paise")}]
    db.commit()
    return {"added": True}


@router.post("/{group_id}/finish/{action}")
def finish(group_id: UUID, action: str, count: int = 0, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    group = load(db, group_id, True)
    if group.owner_id != user.id or action not in ("close", "accept"):
        raise ServiceError(ErrorCode.FORBIDDEN, "Only the host can close this basket.")
    cart = None
    if action == "accept":
        if not group.items or count != len(group.items):
            raise ServiceError(ErrorCode.UNSUPPORTED_CONSTRAINT, "The basket changed. Review the updated items.")
        db.info["defer_cart_commit"] = True
        try:
            for item in group.items:
                cart = add_to_cart(db, user.id, item["id"])
        finally:
            db.info.pop("defer_cart_commit", None)
    db.delete(group)
    db.commit()
    return {"cart": cart}

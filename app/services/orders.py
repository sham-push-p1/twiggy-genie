"""Order preview and placement with confirmation gate and high-value acknowledgement.

Never stores raw confirmation secrets; only SHA-256 hashes are persisted.
Never modifies any delivery address.
"""
import hashlib
import json
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import delete, select
from sqlalchemy.orm import Session, selectinload

from app.db.models import (
    Cart,
    CartItem,
    Dish,
    Order,
    OrderConfirmation,
    OrderItem,
    OrderStatusHistory,
    Restaurant,
    UserProfile,
)
from app.services.billing import HIGH_VALUE_THRESHOLD_PAISE, calculate_bill, check_budget
from app.services.errors import ErrorCode, ServiceError
from app.services.filters import ensure_dish_allowed
from app.services.geo import calculate_eta_minutes, resolve_delivery_point
from app.services.hours import ensure_restaurant_open

CONFIRMATION_TTL_MINUTES = 10
CANCELLABLE_STATUSES = {"PLACED", "ACCEPTED"}
ORDER_LIFECYCLE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]


def hash_confirmation_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _snapshot_hash(payload: dict) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _utcnow(now: Optional[datetime]) -> datetime:
    if now is None:
        return datetime.now(timezone.utc)
    if now.tzinfo is None:
        return now.replace(tzinfo=timezone.utc)
    return now


def _load_cart_snapshot(
    session: Session,
    cart: Cart,
    user_id: uuid.UUID,
    *,
    budget_paise: Optional[int],
    now: datetime,
    enforce_hours: Optional[bool],
):
    items = list(session.scalars(select(CartItem).where(CartItem.cart_id == cart.id).order_by(CartItem.dish_id)))
    if not items or cart.restaurant_id is None:
        raise ServiceError(ErrorCode.NOT_FOUND, "Cart is empty")

    restaurant = session.get(Restaurant, cart.restaurant_id)
    if restaurant is None:
        raise ServiceError(ErrorCode.NOT_FOUND, f"Restaurant {cart.restaurant_id} not found")
    ensure_restaurant_open(restaurant, now=now, enforce_hours=enforce_hours)

    profile = session.get(UserProfile, user_id)
    diet = profile.diet if profile else "nonveg"
    forbidden = list(profile.allergens) if profile and profile.allergens else []
    forbidden.extend(session.info.get("extra_allergens", []))
    effective_budget = budget_paise if budget_paise is not None else (profile.budget_paise if profile else None)

    dish_ids = [item.dish_id for item in items]
    dishes = {
        d.id: d
        for d in session.scalars(
            select(Dish).options(selectinload(Dish.allergens)).where(Dish.id.in_(dish_ids))
        )
    }

    subtotal = 0
    max_prep = 0
    snapshot_items = []
    for item in items:
        dish = dishes.get(item.dish_id)
        if dish is None:
            raise ServiceError(ErrorCode.NOT_FOUND, f"Dish {item.dish_id} not found")
        allergen_set = {da.allergen for da in dish.allergens}
        ensure_dish_allowed(dish, allergen_set, diet=diet, forbidden_allergens=forbidden)
        subtotal += dish.price_paise * item.quantity
        max_prep = max(max_prep, dish.prep_minutes)
        snapshot_items.append({
            "dish_id": dish.id,
            "name": dish.name,
            "quantity": item.quantity,
            "unit_price_paise": dish.price_paise,
            "allergens": sorted(allergen_set),
        })

    bill = calculate_bill(subtotal)
    check_budget(bill.total_paise, effective_budget)
    if profile:
        check_budget(bill.total_paise, profile.budget_paise)

    snapshot_payload = {
        "user_id": str(user_id),
        "cart_id": str(cart.id),
        "cart_version": cart.version,
        "restaurant_id": restaurant.id,
        "address": resolve_delivery_point(session, user_id, restaurant)[2],
        "prep_minutes": max_prep,
        "items": snapshot_items,
        "bill": bill.to_dict(),
    }
    return restaurant, bill, snapshot_items, max_prep, _snapshot_hash(snapshot_payload)


def preview_order(
    session: Session,
    user_id: uuid.UUID,
    *,
    budget_paise: Optional[int] = None,
    now: Optional[datetime] = None,
    enforce_hours: Optional[bool] = None,
) -> dict:
    current = _utcnow(now)
    cart = session.scalar(select(Cart).where(Cart.user_id == user_id))
    if cart is None or cart.restaurant_id is None:
        raise ServiceError(ErrorCode.NOT_FOUND, "Cart is empty")

    restaurant, bill, snapshot_items, max_prep, snap_hash = _load_cart_snapshot(
        session, cart, user_id, budget_paise=budget_paise, now=current, enforce_hours=enforce_hours
    )

    requires_hv = bill.total_paise > HIGH_VALUE_THRESHOLD_PAISE
    raw_token = secrets.token_urlsafe(32)
    token_hash = hash_confirmation_token(raw_token)
    expires_at = current + timedelta(minutes=CONFIRMATION_TTL_MINUTES)

    confirmation = OrderConfirmation(
        id=token_hash,
        user_id=user_id,
        cart_id=cart.id,
        cart_version=cart.version,
        snapshot_hash=snap_hash,
        total_paise=bill.total_paise,
        requires_high_value_ack=requires_hv,
        expires_at=expires_at,
    )
    session.add(confirmation)
    dest_lat, dest_lng, addr_snap = resolve_delivery_point(session, user_id, restaurant)
    eta_minutes = calculate_eta_minutes(max_prep, restaurant, dest_lat, dest_lng)
    limit = session.info.get("max_eta_minutes")
    if limit and eta_minutes > limit:
        session.rollback()
        raise ServiceError(ErrorCode.UNSUPPORTED_CONSTRAINT, f"Cart ETA exceeds {limit} minutes. Your cart is unchanged.")
    session.commit()

    return {
        "confirmation_id": raw_token,
        "confirmation_token": raw_token,
        "expires_at": expires_at.isoformat(),
        "cart_id": str(cart.id),
        "cart_version": cart.version,
        "restaurant_id": restaurant.id,
        "snapshot_hash": snap_hash,
        "items": snapshot_items,
        "bill": bill.to_dict(),
        "eta_minutes": eta_minutes,
        "address_snapshot": addr_snap,
        "requires_high_value_ack": requires_hv,
    }


def _address_snapshot(session: Session, user_id: uuid.UUID, restaurant: Restaurant) -> tuple[float, float, dict]:
    """Read-only snapshot of user's default address or city centroid."""
    return resolve_delivery_point(session, user_id, restaurant)


def place_order(
    session: Session,
    user_id: uuid.UUID,
    *,
    confirmation_token: Optional[str],
    high_value_ack: bool = False,
    budget_paise: Optional[int] = None,
    now: Optional[datetime] = None,
    enforce_hours: Optional[bool] = None,
) -> dict:
    if not confirmation_token:
        raise ServiceError(ErrorCode.CONFIRMATION_REQUIRED, "A valid order confirmation token is required")

    current = _utcnow(now)
    token_hash = hash_confirmation_token(confirmation_token)

    confirmation = session.scalar(
        select(OrderConfirmation)
        .where(OrderConfirmation.id == token_hash)
        .with_for_update()
    )
    if confirmation is None:
        raise ServiceError(ErrorCode.CONFIRMATION_REQUIRED, "Confirmation token is invalid or missing")
    if confirmation.user_id != user_id:
        raise ServiceError(ErrorCode.FORBIDDEN, "Confirmation does not belong to this user")
    if confirmation.used_at is not None:
        raise ServiceError(ErrorCode.CONFIRMATION_STALE, "Confirmation has already been used")

    expires_at = _utcnow(confirmation.expires_at)
    if expires_at <= current:
        raise ServiceError(ErrorCode.CONFIRMATION_STALE, "Confirmation has expired")

    cart = session.scalar(
        select(Cart)
        .where(Cart.id == confirmation.cart_id)
        .with_for_update()
    )
    if cart is None or cart.user_id != user_id or cart.version != confirmation.cart_version:
        raise ServiceError(ErrorCode.CONFIRMATION_STALE, "Cart changed since confirmation preview")

    restaurant, bill, snapshot_items, max_prep, snap_hash = _load_cart_snapshot(
        session, cart, user_id, budget_paise=budget_paise, now=current, enforce_hours=enforce_hours
    )
    if snap_hash != confirmation.snapshot_hash:
        raise ServiceError(ErrorCode.CONFIRMATION_STALE, "Order details changed since confirmation preview")

    requires_hv = bill.total_paise > HIGH_VALUE_THRESHOLD_PAISE
    if requires_hv and not high_value_ack:
        raise ServiceError(
            ErrorCode.HIGH_VALUE_ACK_REQUIRED,
            f"Order total ({bill.total_paise} paise) exceeds {HIGH_VALUE_THRESHOLD_PAISE} paise; high_value_ack=true is required",
            details={"total_paise": bill.total_paise, "threshold_paise": HIGH_VALUE_THRESHOLD_PAISE},
        )

    dest_lat, dest_lng, addr_snap = _address_snapshot(session, user_id, restaurant)
    eta_minutes = calculate_eta_minutes(max_prep, restaurant, dest_lat, dest_lng)

    confirmation.used_at = current
    order = Order(
        user_id=user_id,
        confirmation_id=confirmation.id,
        restaurant_id=restaurant.id,
        status="PLACED",
        subtotal_paise=bill.subtotal_paise,
        tax_paise=bill.tax_paise,
        delivery_paise=bill.delivery_paise,
        total_paise=bill.total_paise,
        eta_minutes=eta_minutes,
        high_value_ack=bool(high_value_ack),
        address_snapshot=addr_snap,
    )
    session.add(order)
    session.flush()

    for item in snapshot_items:
        session.add(OrderItem(
            order_id=order.id,
            dish_id=item["dish_id"],
            name=item["name"],
            unit_price_paise=item["unit_price_paise"],
            quantity=item["quantity"],
            allergens_snapshot=item["allergens"],
        ))
    session.add(OrderStatusHistory(order_id=order.id, status="PLACED"))

    session.execute(delete(CartItem).where(CartItem.cart_id == cart.id))
    cart.restaurant_id = None
    cart.version += 1

    session.commit()
    return {
        "order_id": str(order.id),
        "status": order.status,
        "restaurant_id": order.restaurant_id,
        "bill": bill.to_dict(),
        "eta_minutes": order.eta_minutes,
        "high_value_ack": order.high_value_ack,
        "address_snapshot": addr_snap,
        "items": snapshot_items,
    }


def serialize_order(order: Order) -> dict:
    return {
        "order_id": str(order.id),
        "restaurant_id": order.restaurant_id,
        "status": order.status,
        "bill": {
            "subtotal_paise": order.subtotal_paise,
            "tax_paise": order.tax_paise,
            "delivery_paise": order.delivery_paise,
            "total_paise": order.total_paise,
        },
        "eta_minutes": order.eta_minutes,
        "high_value_ack": order.high_value_ack,
        "address_snapshot": order.address_snapshot,
        "created_at": order.created_at.isoformat() if order.created_at else None,
        "items": [
            {
                "dish_id": item.dish_id,
                "name": item.name,
                "unit_price_paise": item.unit_price_paise,
                "quantity": item.quantity,
                "allergens": item.allergens_snapshot,
            }
            for item in order.items
        ],
    }


def list_orders_for_user(session: Session, user_id: uuid.UUID) -> list[dict]:
    orders = session.scalars(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.user_id == user_id)
        .order_by(Order.created_at.desc())
    )
    return [serialize_order(o) for o in orders]


def get_order_for_user(session: Session, user_id: uuid.UUID, order_id: uuid.UUID) -> dict:
    order = session.scalar(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.id == order_id)
    )
    if order is None:
        raise ServiceError(ErrorCode.NOT_FOUND, f"Order {order_id} not found")
    if order.user_id != user_id:
        raise ServiceError(ErrorCode.FORBIDDEN, "Order does not belong to this user")
    return serialize_order(order)


def cancel_order(session: Session, user_id: uuid.UUID, order_id: uuid.UUID) -> dict:
    """Cancel an order owned by user_id only if status is PLACED or ACCEPTED."""
    order = session.scalar(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.id == order_id)
        .with_for_update()
    )
    if order is None:
        raise ServiceError(ErrorCode.NOT_FOUND, f"Order {order_id} not found")
    if order.user_id != user_id:
        raise ServiceError(ErrorCode.FORBIDDEN, "Order does not belong to this user")
    if order.status not in CANCELLABLE_STATUSES:
        raise ServiceError(
            ErrorCode.UNSUPPORTED_CONSTRAINT,
            f"Order in status {order.status} cannot be cancelled",
            details={"status": order.status, "cancellable": sorted(CANCELLABLE_STATUSES)},
        )
    order.status = "CANCELLED"
    session.add(OrderStatusHistory(order_id=order.id, status="CANCELLED"))
    session.commit()
    return serialize_order(order)


def advance_order_status(session: Session, user_id: uuid.UUID, order_id: uuid.UUID) -> dict:
    """Order-status simulator: PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED."""
    order = session.scalar(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.id == order_id)
        .with_for_update()
    )
    if order is None:
        raise ServiceError(ErrorCode.NOT_FOUND, f"Order {order_id} not found")
    if order.user_id != user_id:
        raise ServiceError(ErrorCode.FORBIDDEN, "Order does not belong to this user")
    if order.status not in ORDER_LIFECYCLE:
        raise ServiceError(
            ErrorCode.UNSUPPORTED_CONSTRAINT,
            f"Order in status {order.status} cannot be advanced",
            details={"status": order.status},
        )
    idx = ORDER_LIFECYCLE.index(order.status)
    if idx >= len(ORDER_LIFECYCLE) - 1:
        return serialize_order(order)
    next_status = ORDER_LIFECYCLE[idx + 1]
    order.status = next_status
    session.add(OrderStatusHistory(order_id=order.id, status=next_status))
    session.commit()
    return serialize_order(order)

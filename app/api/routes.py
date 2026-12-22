"""REST API routes delegating all business rules to app/services/."""
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.auth import enable_eval_tokens, get_current_user, issue_access_token
from app.api.schemas import (
    AddCartItemRequest,
    EvalTokenRequest,
    PlaceOrderRequest,
    PreviewOrderRequest,
    UpdateCartItemRequest,
)
from app.db.models import Order, Restaurant, User
from app.db.session import get_db
from app.services import (
    ErrorCode,
    ServiceError,
    add_to_cart,
    filter_dishes,
    get_cart,
    place_order,
    preview_order,
    remove_from_cart,
    safe_restaurant_summary,
    update_cart_item,
)

router = APIRouter()


def _serialize_order(order: Order) -> dict:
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


@router.get("/health")
def health() -> dict:
    return {"status": "ok"}


@router.post("/auth/eval-token")
def create_eval_token(body: EvalTokenRequest, db: Session = Depends(get_db)) -> dict:
    if not enable_eval_tokens():
        raise ServiceError(ErrorCode.FORBIDDEN, "Eval token issuance is disabled")
    user = db.scalar(select(User).where(User.email == body.email))
    if user is None:
        user = User(email=body.email)
        db.add(user)
        db.flush()
    raw_token, expires_at = issue_access_token(db, user.id)
    return {
        "access_token": raw_token,
        "token_type": "bearer",
        "expires_at": expires_at.isoformat(),
        "user_id": str(user.id),
    }


@router.get("/restaurants")
def list_restaurants(
    city: Optional[str] = Query(default=None),
    cuisine: Optional[str] = Query(default=None),
    open_only: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> list[dict]:
    stmt = select(Restaurant)
    if city is not None:
        stmt = stmt.where(Restaurant.city == city)
    if cuisine is not None:
        stmt = stmt.where(Restaurant.cuisine == cuisine)
    if open_only:
        stmt = stmt.where(Restaurant.is_open.is_(True))
    stmt = stmt.order_by(Restaurant.rating.desc(), Restaurant.id.asc())
    return [safe_restaurant_summary(r) for r in db.scalars(stmt)]


@router.get("/dishes")
def list_dishes(
    restaurant_id: Optional[str] = Query(default=None),
    city: Optional[str] = Query(default=None),
    diet: str = Query(default="any"),
    allergens: Optional[list[str]] = Query(default=None),
    db: Session = Depends(get_db),
) -> list[dict]:
    return filter_dishes(
        db,
        restaurant_id=restaurant_id,
        city=city,
        diet=diet,
        allergens=allergens,
    )


@router.get("/cart")
def read_cart(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return get_cart(db, user.id)


@router.post("/cart/items")
def add_item(
    body: AddCartItemRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return add_to_cart(
        db,
        user.id,
        body.dish_id,
        body.quantity,
        diet=body.diet,
        allergens=body.allergens,
    )


@router.patch("/cart/items/{dish_id}")
def update_item(
    dish_id: str,
    body: UpdateCartItemRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return update_cart_item(db, user.id, dish_id, body.quantity)


@router.delete("/cart/items/{dish_id}")
def delete_item(
    dish_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return remove_from_cart(db, user.id, dish_id)


@router.post("/orders/preview")
def create_order_preview(
    body: PreviewOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return preview_order(db, user.id, budget_paise=body.budget_paise)


@router.post("/orders")
def submit_order(
    body: PlaceOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return place_order(
        db,
        user.id,
        confirmation_token=body.confirmation_token,
        high_value_ack=body.high_value_ack,
        budget_paise=body.budget_paise,
    )


@router.get("/orders")
def list_orders(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    orders = db.scalars(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.user_id == user.id)
        .order_by(Order.created_at.desc())
    )
    return [_serialize_order(o) for o in orders]


@router.get("/orders/{order_id}")
def get_order(
    order_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    order = db.scalar(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.id == order_id)
    )
    if order is None:
        raise ServiceError(ErrorCode.NOT_FOUND, f"Order {order_id} not found")
    if order.user_id != user.id:
        raise ServiceError(ErrorCode.FORBIDDEN, "Order does not belong to this user")
    return _serialize_order(order)

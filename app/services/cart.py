"""Cart service: single restaurant per cart, versioned updates, live dish pricing."""
import uuid
from datetime import datetime
from typing import Iterable, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.db.models import Cart, CartItem, Dish, Restaurant, User, UserProfile
from app.services.billing import calculate_bill, check_budget
from app.services.errors import ErrorCode, ServiceError
from app.services.filters import profile_constraints, ensure_dish_allowed, safe_restaurant_summary
from app.services.hours import ensure_restaurant_open


def get_or_create_cart(session: Session, user_id: uuid.UUID) -> Cart:
    cart = session.scalar(
        select(Cart)
        .options(selectinload(Cart.items))
        .where(Cart.user_id == user_id)
    )
    if cart is None:
        cart = Cart(user_id=user_id, restaurant_id=None, version=0)
        session.add(cart)
        session.flush()
    return cart


def _build_cart_view(session: Session, cart: Cart) -> dict:
    items = list(session.scalars(select(CartItem).where(CartItem.cart_id == cart.id).order_by(CartItem.dish_id)))
    if not items or cart.restaurant_id is None:
        return {
            "cart_id": str(cart.id),
            "restaurant_id": None,
            "restaurant": None,
            "version": cart.version,
            "items": [],
            "bill": None,
        }

    restaurant = session.get(Restaurant, cart.restaurant_id)
    dish_ids = [item.dish_id for item in items]
    dishes = {
        d.id: d
        for d in session.scalars(
            select(Dish).options(selectinload(Dish.allergens)).where(Dish.id.in_(dish_ids))
        )
    }

    subtotal = 0
    item_views = []
    for item in items:
        dish = dishes[item.dish_id]
        line_total = dish.price_paise * item.quantity
        subtotal += line_total
        item_views.append({
            "dish_id": dish.id,
            "name": dish.name,
            "quantity": item.quantity,
            "unit_price_paise": dish.price_paise,
            "line_total_paise": line_total,
            "allergens": sorted(da.allergen for da in dish.allergens),
            "allergens_known": dish.allergens_known,
        })

    bill = calculate_bill(subtotal)
    return {
        "cart_id": str(cart.id),
        "restaurant_id": cart.restaurant_id,
        "restaurant": safe_restaurant_summary(restaurant) if restaurant else None,
        "version": cart.version,
        "items": item_views,
        "bill": bill.to_dict(),
    }


def get_cart(session: Session, user_id: uuid.UUID) -> dict:
    cart = get_or_create_cart(session, user_id)
    return _build_cart_view(session, cart)


def _finish_change(session, cart, budget, check):
    cart.version += 1
    session.flush()
    view = _build_cart_view(session, cart)
    if check:
        profile = session.get(UserProfile, cart.user_id)
        try:
            for cap in (budget, profile.budget_paise if profile else None):
                check_budget(view["bill"]["total_paise"], cap)
        except ServiceError:
            session.rollback()
            raise
    if not session.info.get("defer_cart_commit"):
        session.commit()
    return view


def add_to_cart(
    session: Session,
    user_id: uuid.UUID,
    dish_id: str,
    quantity: int = 1,
    *,
    diet: Optional[str] = None,
    allergens: Optional[Iterable[str]] = None,
    budget_paise: Optional[int] = None,
    now: Optional[datetime] = None,
    enforce_hours: Optional[bool] = None,
) -> dict:
    if quantity <= 0:
        raise ServiceError(ErrorCode.UNSUPPORTED_CONSTRAINT, "quantity must be positive", details={"quantity": quantity})

    dish = session.scalar(
        select(Dish)
        .options(selectinload(Dish.allergens), selectinload(Dish.restaurant))
        .where(Dish.id == dish_id)
    )
    if dish is None:
        raise ServiceError(ErrorCode.NOT_FOUND, f"Dish {dish_id} not found", details={"dish_id": dish_id})

    ensure_restaurant_open(dish.restaurant, now=now, enforce_hours=enforce_hours)

    profile = session.get(UserProfile, user_id)
    effective_diet, effective_allergens = profile_constraints(profile, diet, allergens)
    dish_allergens = {da.allergen for da in dish.allergens}
    ensure_dish_allowed(dish, dish_allergens, diet=effective_diet, forbidden_allergens=effective_allergens)

    session.scalar(select(User).where(User.id == user_id).with_for_update())
    cart = get_or_create_cart(session, user_id)
    if cart.restaurant_id is not None and cart.restaurant_id != dish.restaurant_id:
        raise ServiceError(
            ErrorCode.ONE_RESTAURANT_ONLY,
            f"Cart already contains items from restaurant {cart.restaurant_id}",
            details={
                "cart_restaurant_id": cart.restaurant_id,
                "dish_restaurant_id": dish.restaurant_id,
            },
        )

    cart.restaurant_id = dish.restaurant_id
    existing = session.scalar(
        select(CartItem).where(CartItem.cart_id == cart.id, CartItem.dish_id == dish_id)
    )
    if existing:
        existing.quantity += quantity
    else:
        session.add(CartItem(cart_id=cart.id, dish_id=dish_id, quantity=quantity))

    return _finish_change(session, cart, budget_paise if quantity > 0 else None, quantity > 0)


def update_cart_item(
    session: Session,
    user_id: uuid.UUID,
    dish_id: str,
    quantity: int,
    *, budget_paise: Optional[int] = None,
) -> dict:
    session.scalar(select(User).where(User.id == user_id).with_for_update())
    cart = session.scalar(select(Cart).where(Cart.user_id == user_id))
    if cart is None:
        raise ServiceError(ErrorCode.NOT_FOUND, "Cart not found")

    item = session.scalar(
        select(CartItem).where(CartItem.cart_id == cart.id, CartItem.dish_id == dish_id)
    )
    if item is None:
        raise ServiceError(ErrorCode.NOT_FOUND, f"Dish {dish_id} is not in the cart", details={"dish_id": dish_id})

    if quantity <= 0:
        session.delete(item)
        session.flush()
        remaining = session.scalar(select(CartItem.id).where(CartItem.cart_id == cart.id))
        if remaining is None:
            cart.restaurant_id = None
    else:
        dish = session.get(Dish, dish_id)
        diet, forbidden = profile_constraints(session.get(UserProfile, user_id))
        ensure_restaurant_open(dish.restaurant)
        ensure_dish_allowed(dish, {a.allergen for a in dish.allergens}, diet=diet, forbidden_allergens=forbidden)
        item.quantity = quantity

    return _finish_change(session, cart, budget_paise if quantity > 0 else None, quantity > 0)


def remove_from_cart(
    session: Session,
    user_id: uuid.UUID,
    dish_id: str,
) -> dict:
    return update_cart_item(session, user_id, dish_id, quantity=0)

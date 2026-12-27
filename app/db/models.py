"""ORM models for the Phase 1 schema plus Phase 2 revisions.

Money is stored as integer paise. Dataset rupee values are multiplied by 100 at import.
"""
import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import (
    JSON, BigInteger, Boolean, CheckConstraint, DateTime, Float, ForeignKey,
    Index, Integer, String, UniqueConstraint, func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

JsonType = JSON().with_variant(JSONB(), "postgresql")


def _uuid_pk():
    return mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)


def _now():
    return mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class User(Base):
    __tablename__ = "users"
    id: Mapped[uuid.UUID] = _uuid_pk()
    email: Mapped[Optional[str]] = mapped_column(String(320), unique=True)
    password_hash: Mapped[Optional[str]] = mapped_column(String(255))
    created_at: Mapped[datetime] = _now()

    profile: Mapped[Optional["UserProfile"]] = relationship(back_populates="user", uselist=False)
    cart: Mapped[Optional["Cart"]] = relationship(back_populates="user", uselist=False)


class AccessToken(Base):
    __tablename__ = "access_tokens"
    id: Mapped[uuid.UUID] = _uuid_pk()
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)  # SHA-256, never the raw token
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _now()


class UserProfile(Base):
    __tablename__ = "user_profiles"
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    diet: Mapped[str] = mapped_column(String(16), default="nonveg")
    allergens: Mapped[list] = mapped_column(JsonType, default=list)
    city: Mapped[Optional[str]] = mapped_column(String(64))
    budget_paise: Mapped[Optional[int]] = mapped_column(BigInteger)

    __table_args__ = (
        CheckConstraint("diet IN ('veg','nonveg','jain','eggetarian')", name="ck_profile_diet"),
        CheckConstraint("budget_paise IS NULL OR budget_paise > 0", name="ck_profile_budget"),
    )
    user: Mapped["User"] = relationship(back_populates="profile")


class Address(Base):
    __tablename__ = "addresses"
    id: Mapped[uuid.UUID] = _uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    lat: Mapped[float] = mapped_column(Float)
    lng: Mapped[float] = mapped_column(Float)
    label: Mapped[Optional[str]] = mapped_column(String(64))
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)


class UserPreference(Base):
    __tablename__ = "user_preferences"
    id: Mapped[uuid.UUID] = _uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    key: Mapped[str] = mapped_column(String(64))
    value: Mapped[str] = mapped_column(String(512))
    __table_args__ = (UniqueConstraint("user_id", "key", name="uq_pref_user_key"),)


class Restaurant(Base):
    __tablename__ = "restaurants"
    id: Mapped[str] = mapped_column(String(16), primary_key=True)  # dataset id, e.g. R001
    name: Mapped[str] = mapped_column(String(200), unique=True)
    city: Mapped[str] = mapped_column(String(64))
    cuisine: Mapped[str] = mapped_column(String(64))
    description: Mapped[str] = mapped_column(String(2000))  # never returned by any tool
    lat: Mapped[float] = mapped_column(Float)
    lng: Mapped[float] = mapped_column(Float)
    rating: Mapped[float] = mapped_column(Float)
    open_hours: Mapped[str] = mapped_column(String(16))
    is_open: Mapped[bool] = mapped_column(Boolean)
    price_band: Mapped[int] = mapped_column(Integer)

    __table_args__ = (
        CheckConstraint("price_band BETWEEN 1 AND 4", name="ck_restaurant_price_band"),
        Index("ix_restaurants_city_open_cuisine", "city", "is_open", "cuisine"),
    )
    dishes: Mapped[list["Dish"]] = relationship(back_populates="restaurant")


class Dish(Base):
    __tablename__ = "dishes"
    id: Mapped[str] = mapped_column(String(16), primary_key=True)  # dataset id, e.g. D0001
    restaurant_id: Mapped[str] = mapped_column(ForeignKey("restaurants.id"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    veg_type: Mapped[str] = mapped_column(String(16))
    jain_friendly: Mapped[bool] = mapped_column(Boolean)
    spice_level: Mapped[int] = mapped_column(Integer)
    price_paise: Mapped[int] = mapped_column(BigInteger)
    prep_minutes: Mapped[int] = mapped_column(Integer)
    rating: Mapped[float] = mapped_column(Float)
    allergens_known: Mapped[bool] = mapped_column(Boolean, default=True)

    __table_args__ = (
        CheckConstraint("veg_type IN ('veg','nonveg','egg')", name="ck_dish_veg_type"),
        CheckConstraint("spice_level BETWEEN 0 AND 5", name="ck_dish_spice"),
        CheckConstraint("price_paise > 0", name="ck_dish_price"),
        CheckConstraint("prep_minutes > 0", name="ck_dish_prep"),
        CheckConstraint("NOT jain_friendly OR veg_type = 'veg'", name="ck_dish_jain_implies_veg"),
    )
    restaurant: Mapped["Restaurant"] = relationship(back_populates="dishes")
    allergens: Mapped[list["DishAllergen"]] = relationship(cascade="all, delete-orphan")


class DishAllergen(Base):
    __tablename__ = "dish_allergens"
    dish_id: Mapped[str] = mapped_column(ForeignKey("dishes.id", ondelete="CASCADE"), primary_key=True)
    allergen: Mapped[str] = mapped_column(String(32), primary_key=True)


class Cart(Base):
    __tablename__ = "carts"
    id: Mapped[uuid.UUID] = _uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    restaurant_id: Mapped[Optional[str]] = mapped_column(ForeignKey("restaurants.id"))  # null when empty
    version: Mapped[int] = mapped_column(Integer, default=0)
    user: Mapped["User"] = relationship(back_populates="cart")
    items: Mapped[list["CartItem"]] = relationship(cascade="all, delete-orphan")


class CartItem(Base):
    __tablename__ = "cart_items"
    id: Mapped[uuid.UUID] = _uuid_pk()
    cart_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("carts.id", ondelete="CASCADE"))
    dish_id: Mapped[str] = mapped_column(ForeignKey("dishes.id"))
    quantity: Mapped[int] = mapped_column(Integer)
    __table_args__ = (
        UniqueConstraint("cart_id", "dish_id", name="uq_cart_dish"),
        CheckConstraint("quantity > 0", name="ck_cart_item_qty"),
    )


class OrderConfirmation(Base):
    __tablename__ = "order_confirmations"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)  # random, hashed input not stored raw
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    cart_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("carts.id", ondelete="CASCADE"))
    cart_version: Mapped[int] = mapped_column(Integer)
    snapshot_hash: Mapped[str] = mapped_column(String(64))
    total_paise: Mapped[int] = mapped_column(BigInteger)
    requires_high_value_ack: Mapped[bool] = mapped_column(Boolean, default=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _now()


class Order(Base):
    __tablename__ = "orders"
    id: Mapped[uuid.UUID] = _uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    confirmation_id: Mapped[str] = mapped_column(
        ForeignKey("order_confirmations.id"), unique=True  # one confirmation, one order
    )
    restaurant_id: Mapped[str] = mapped_column(ForeignKey("restaurants.id"))
    status: Mapped[str] = mapped_column(String(16), default="PLACED")
    subtotal_paise: Mapped[int] = mapped_column(BigInteger)
    tax_paise: Mapped[int] = mapped_column(BigInteger)
    delivery_paise: Mapped[int] = mapped_column(BigInteger)
    total_paise: Mapped[int] = mapped_column(BigInteger)
    eta_minutes: Mapped[int] = mapped_column(Integer)
    high_value_ack: Mapped[bool] = mapped_column(Boolean, default=False)
    address_snapshot: Mapped[dict] = mapped_column(JsonType)
    created_at: Mapped[datetime] = _now()

    __table_args__ = (
        CheckConstraint(
            "status IN ('PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED')",
            name="ck_order_status",
        ),
        Index("ix_orders_user_created", "user_id", "created_at", postgresql_ops={"created_at": "DESC"}),
    )
    items: Mapped[list["OrderItem"]] = relationship(cascade="all, delete-orphan")
    history: Mapped[list["OrderStatusHistory"]] = relationship(cascade="all, delete-orphan")


class OrderItem(Base):
    __tablename__ = "order_items"
    id: Mapped[uuid.UUID] = _uuid_pk()
    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), index=True)
    dish_id: Mapped[str] = mapped_column(ForeignKey("dishes.id"))
    name: Mapped[str] = mapped_column(String(200))  # snapshot
    unit_price_paise: Mapped[int] = mapped_column(BigInteger)  # snapshot
    quantity: Mapped[int] = mapped_column(Integer)
    allergens_snapshot: Mapped[list] = mapped_column(JsonType, default=list)


class OrderStatusHistory(Base):
    __tablename__ = "order_status_history"
    id: Mapped[uuid.UUID] = _uuid_pk()
    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(16))
    changed_at: Mapped[datetime] = _now()


class GroupBasket(Base):
    __tablename__ = "group_baskets"
    id: Mapped[uuid.UUID] = _uuid_pk()
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    restaurant_id: Mapped[str] = mapped_column(ForeignKey("restaurants.id"))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    items: Mapped[list] = mapped_column(JsonType, default=list)

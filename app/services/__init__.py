"""Business-rule service layer shared by REST and MCP."""
from app.services.billing import (
    DELIVERY_FEE_PAISE,
    HIGH_VALUE_THRESHOLD_PAISE,
    TAX_RATE_PERCENT,
    Bill,
    calculate_bill,
    check_budget,
)
from app.services.cart import add_to_cart, get_cart, get_or_create_cart, remove_from_cart, update_cart_item
from app.services.errors import ErrorCode, ServiceError
from app.services.filters import (
    ensure_dish_allowed,
    filter_dishes,
    safe_dish_summary,
    safe_restaurant_summary,
    validate_allergens,
    validate_diet,
)
from app.services.hours import enforce_hours_enabled, ensure_restaurant_open, is_within_open_hours
from app.services.orders import CONFIRMATION_TTL_MINUTES, hash_confirmation_token, place_order, preview_order

__all__ = [
    "Bill",
    "CONFIRMATION_TTL_MINUTES",
    "DELIVERY_FEE_PAISE",
    "ErrorCode",
    "HIGH_VALUE_THRESHOLD_PAISE",
    "ServiceError",
    "TAX_RATE_PERCENT",
    "add_to_cart",
    "calculate_bill",
    "check_budget",
    "enforce_hours_enabled",
    "ensure_dish_allowed",
    "ensure_restaurant_open",
    "filter_dishes",
    "get_cart",
    "get_or_create_cart",
    "hash_confirmation_token",
    "is_within_open_hours",
    "place_order",
    "preview_order",
    "remove_from_cart",
    "safe_dish_summary",
    "safe_restaurant_summary",
    "update_cart_item",
    "validate_allergens",
    "validate_diet",
]

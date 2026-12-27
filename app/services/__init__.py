"""Business-rule service layer shared by REST and MCP."""
from app.services.auth import get_profile, hash_password, login_user, register_user, update_profile, verify_password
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
from app.services.geo import calculate_eta_minutes, city_centroid, haversine_km, resolve_delivery_point
from app.services.hours import enforce_hours_enabled, ensure_restaurant_open, is_within_open_hours
from app.services.injection import detect_injections, get_injection_audit, is_injection_flagged
from app.services.orders import (
    CANCELLABLE_STATUSES,
    CONFIRMATION_TTL_MINUTES,
    ORDER_LIFECYCLE,
    advance_order_status,
    cancel_order,
    get_order_for_user,
    hash_confirmation_token,
    list_orders_for_user,
    place_order,
    preview_order,
    serialize_order,
)
from app.services.planner import plan_group_meal

__all__ = [
    "Bill",
    "CANCELLABLE_STATUSES",
    "CONFIRMATION_TTL_MINUTES",
    "DELIVERY_FEE_PAISE",
    "ErrorCode",
    "HIGH_VALUE_THRESHOLD_PAISE",
    "ORDER_LIFECYCLE",
    "ServiceError",
    "TAX_RATE_PERCENT",
    "add_to_cart",
    "advance_order_status",
    "calculate_bill",
    "calculate_eta_minutes",
    "cancel_order",
    "check_budget",
    "city_centroid",
    "detect_injections",
    "enforce_hours_enabled",
    "ensure_dish_allowed",
    "ensure_restaurant_open",
    "filter_dishes",
    "get_cart",
    "get_injection_audit",
    "get_or_create_cart",
    "get_order_for_user",
    "get_profile",
    "hash_confirmation_token",
    "hash_password",
    "haversine_km",
    "is_injection_flagged",
    "is_within_open_hours",
    "list_orders_for_user",
    "login_user",
    "place_order",
    "plan_group_meal",
    "preview_order",
    "register_user",
    "remove_from_cart",
    "resolve_delivery_point",
    "safe_dish_summary",
    "safe_restaurant_summary",
    "serialize_order",
    "update_cart_item",
    "update_profile",
    "validate_allergens",
    "validate_diet",
    "verify_password",
]

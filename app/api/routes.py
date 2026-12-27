"""REST API routes delegating all business rules to app/services/."""
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.auth import enable_eval_tokens, get_current_user, issue_access_token
from app.api.schemas import (
    AddCartItemRequest,
    ChatRequest,
    ContractEvalTokenRequest,
    EvalTokenRequest,
    GroupPlanRequest,
    LoginRequest,
    PlaceOrderRequest,
    PreviewOrderRequest,
    ProfileUpdateRequest,
    RegisterRequest,
    UpdateCartItemRequest,
)
from app.db.models import Restaurant, User, UserProfile
from app.db.session import get_db
from app.services import (
    ErrorCode,
    ServiceError,
    add_to_cart,
    advance_order_status,
    cancel_order,
    filter_dishes,
    get_cart,
    get_injection_audit,
    get_order_for_user,
    get_profile,
    list_orders_for_user,
    login_user,
    place_order,
    plan_group_meal,
    preview_order,
    register_user,
    remove_from_cart,
    safe_restaurant_summary,
    update_cart_item,
    update_profile,
    validate_allergens,
)

from app.api.groups import router as groups
from app.api.streams import router as streams

router = APIRouter()
router.include_router(groups)
router.include_router(streams)


@router.get("/health")
def health() -> dict:
    return {"status": "ok"}


@router.post("/auth/register")
def register(body: RegisterRequest, db: Session = Depends(get_db)) -> dict:
    user = register_user(
        db,
        body.email,
        body.password,
        diet=body.diet,
        allergens=body.allergens,
        city=body.city,
        address=body.address,
        budget_paise=body.budget_paise,
    )
    raw_token, expires_at = issue_access_token(db, user.id)
    return {
        "access_token": raw_token,
        "token_type": "bearer",
        "expires_at": expires_at.isoformat(),
        "user_id": str(user.id),
        "profile": get_profile(db, user.id),
    }


@router.post("/auth/login")
def login(body: LoginRequest, db: Session = Depends(get_db)) -> dict:
    user = login_user(db, body.email, body.password)
    raw_token, expires_at = issue_access_token(db, user.id)
    return {
        "access_token": raw_token,
        "token_type": "bearer",
        "expires_at": expires_at.isoformat(),
        "user_id": str(user.id),
        "profile": get_profile(db, user.id),
    }


@router.post("/auth/eval-token")
def create_eval_token(body: EvalTokenRequest, db: Session = Depends(get_db)) -> dict:
    if not enable_eval_tokens():
        raise ServiceError(ErrorCode.FORBIDDEN, "Eval token issuance is disabled")
    if body.email.strip().lower() == "demo@twiggygenie.app":
        return create_contract_eval_token(ContractEvalTokenRequest(city="Bengaluru", budget=500), db)
    user = db.scalar(select(User).where(User.email == body.email.strip().lower()))
    if body.email.lower().strip().endswith("@twiggygenie.local") or (user is not None and user.password_hash):
        raise ServiceError(ErrorCode.FORBIDDEN, "Use normal login for registered accounts")
    if user is None:
        user = User(email=body.email.strip().lower())
        db.add(user)
        db.flush()
    raw_token, expires_at = issue_access_token(db, user.id)
    return {
        "access_token": raw_token,
        "token_type": "bearer",
        "expires_at": expires_at.isoformat(),
        "user_id": str(user.id),
    }


@router.post("/eval/token")
def create_contract_eval_token(body: ContractEvalTokenRequest, db: Session = Depends(get_db)) -> dict:
    """Required automated-test contract: creates a fresh user with the given profile and returns {"token": "..."}."""
    if not enable_eval_tokens():
        raise ServiceError(ErrorCode.FORBIDDEN, "Eval token issuance is disabled")

    norm_diet = body.diet.strip().lower()
    if norm_diet not in ("veg", "nonveg", "jain", "eggetarian"):
        raise ServiceError(
            ErrorCode.UNSUPPORTED_CONSTRAINT,
            f"Unsupported diet: {body.diet!r}. Must be one of: veg, nonveg, jain, eggetarian",
        )
    norm_allergens = sorted(validate_allergens(body.allergens))

    fresh_email = f"eval-{uuid.uuid4().hex[:12]}@twiggygenie.local"
    user = User(email=fresh_email)
    db.add(user)
    db.flush()
    db.add(UserProfile(
        user_id=user.id,
        diet=norm_diet,
        allergens=norm_allergens,
        city=body.city,
        budget_paise=(int(body.budget) * 100 if body.budget is not None else None),
    ))
    raw_token, expires_at = issue_access_token(db, user.id)
    return {
        "token": raw_token,
        "access_token": raw_token,
        "token_type": "bearer",
        "expires_at": expires_at.isoformat(),
        "user_id": str(user.id),
        "profile": {
            "diet": norm_diet,
            "allergens": norm_allergens,
            "city": body.city,
            "budget_paise": (int(body.budget) * 100 if body.budget is not None else None),
        },
    }


@router.get("/profile")
def read_profile(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return get_profile(db, user.id)


@router.put("/profile")
def edit_profile(
    body: ProfileUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return update_profile(
        db,
        user.id,
        diet=body.diet,
        allergens=body.allergens,
        city=body.city,
        address=body.address,
        budget_paise=body.budget_paise,
    )


@router.get("/restaurants")
def list_restaurants(
    city: Optional[str] = Query(default=None),
    cuisine: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None, max_length=80),
    allergens: Optional[list[str]] = Query(default=None),
    open_only: bool = Query(default=False),
    diet: Optional[str] = Query(default=None),
    max_price_paise: Optional[int] = Query(default=None, gt=0),
    max_eta_minutes: Optional[int] = Query(default=None, gt=0),
    min_rating: Optional[float] = Query(default=None, ge=0, le=5),
    price_band: Optional[int] = Query(default=None, ge=1, le=4),
    db: Session = Depends(get_db),
) -> list[dict]:
    stmt = select(Restaurant)
    if city is not None:
        stmt = stmt.where(Restaurant.city == city)
    if cuisine is not None:
        stmt = stmt.where(Restaurant.cuisine == cuisine)
    if open_only:
        stmt = stmt.where(Restaurant.is_open.is_(True))
    if min_rating is not None:
        stmt = stmt.where(Restaurant.rating >= min_rating)
    if price_band is not None:
        stmt = stmt.where(Restaurant.price_band == price_band)
    query = (q or "").strip().casefold()
    if diet or allergens or max_price_paise or max_eta_minutes or query:
        available = filter_dishes(db, city=city, diet=diet or "nonveg", allergens=allergens,
                                  max_eta_minutes=max_eta_minutes, max_price_paise=max_price_paise)
        ids = {d["restaurant_id"] for d in available if not query or any(
            query in field.casefold() for field in (d["name"], d["restaurant"]["name"], d["restaurant"]["cuisine"])
        )}
        stmt = stmt.where(Restaurant.id.in_(ids))
    stmt = stmt.order_by(Restaurant.rating.desc(), Restaurant.id.asc())
    return [safe_restaurant_summary(r) for r in db.scalars(stmt)]


@router.get("/dishes")
def list_dishes(
    restaurant_id: Optional[str] = Query(default=None),
    city: Optional[str] = Query(default=None),
    diet: str = Query(default="nonveg"),
    allergens: Optional[list[str]] = Query(default=None),
    spice: Optional[str] = Query(default=None),
    max_price_paise: Optional[int] = Query(default=None, gt=0),
    max_eta_minutes: Optional[int] = Query(default=None, gt=0),
    search: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
) -> list[dict]:
    return filter_dishes(
        db,
        restaurant_id=restaurant_id,
        city=city,
        diet=diet,
        allergens=allergens,
        spice=spice,
        max_price_paise=max_price_paise,
        max_eta_minutes=max_eta_minutes,
        search=search,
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
    return list_orders_for_user(db, user.id)


@router.get("/orders/{order_id}")
def get_order(
    order_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return get_order_for_user(db, user.id, order_id)


@router.post("/orders/{order_id}/cancel")
def cancel_user_order(
    order_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return cancel_order(db, user.id, order_id)


@router.post("/orders/{order_id}/advance")
def advance_user_order(
    order_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Simulator endpoint advancing PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED."""
    return advance_order_status(db, user.id, order_id)


@router.get("/security/injections")
def injection_audit(db: Session = Depends(get_db)) -> dict:
    """Return safe audit metadata for planted prompt injections (never raw description text)."""
    return get_injection_audit(db)


from app.services.recommendations import get_contextual_suggestions


@router.get("/recommendations/contextual")
def contextual_recommendations(
    city: str = Query(default="Bengaluru"),
    diet: str = Query(default="nonveg"),
    allergens: Optional[list[str]] = Query(default=None),
    max_price_paise: Optional[int] = Query(default=None, gt=0),
    limit: int = Query(default=4, ge=1, le=12),
    db: Session = Depends(get_db),
) -> dict:
    """Weather & time-of-day picks, strictly filtered by diet and allergens."""
    return get_contextual_suggestions(
        db,
        city=city,
        diet=diet,
        allergens=allergens,
        max_price_paise=max_price_paise,
        limit=limit,
    )


@router.get("/eval/latest")
def latest_eval() -> dict:
    from app.services.evaluation import get_last_eval_result

    last = get_last_eval_result()
    return last if last is not None else {"ran_at": None, "total": 40, "passed": 0, "failed": 0, "pass_rate_percent": 0.0, "results": []}


@router.post("/eval/run")
def execute_eval(db: Session = Depends(get_db)) -> dict:
    from app.services.evaluation import run_all_intents_eval

    return run_all_intents_eval(db)


@router.post("/planner")
def group_meal_planner(body: GroupPlanRequest, db: Session = Depends(get_db)) -> dict:
    """Build a single-restaurant group order fitting total budget and every person's constraints."""
    return plan_group_meal(
        db,
        total_budget_paise=body.total_budget_paise,
        people=[p.model_dump() for p in body.people],
        city=body.city,
        restaurant_id=body.restaurant_id,
        spice=body.spice,
    )


@router.post("/chat")
def chat_with_genie(
    body: ChatRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    from app.agent.graph import run_genie

    return run_genie(
        db=db,
        user=user,
        message=body.message,
        pending_confirmation_token=body.pending_confirmation_token,
        high_value_ack=body.high_value_ack,
        budget_paise=body.budget_paise,
        last_restaurant_id=body.last_restaurant_id,
        last_dish_id=body.last_dish_id,
        suggested_ids=body.suggested_ids,
        previous_eta=body.previous_eta,
    )

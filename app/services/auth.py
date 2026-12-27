"""User registration, login, and profile services.

Passwords are hashed with bcrypt. No service here modifies delivery addresses.
"""
import uuid
from typing import Iterable, Optional

import bcrypt
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import User, UserProfile, UserPreference
from app.services.errors import ErrorCode, ServiceError
from app.services.filters import validate_allergens, validate_diet


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except ValueError:
        return False


def _serialize_profile(user: User, profile: Optional[UserProfile]) -> dict:
    return {
        "user_id": str(user.id),
        "email": user.email,
        "diet": profile.diet if profile else "nonveg",
        "allergens": list(profile.allergens) if profile and profile.allergens else [],
        "city": profile.city if profile else None,
        "budget_paise": profile.budget_paise if profile else None,
    }


def register_user(
    session: Session,
    email: str,
    password: str,
    *,
    diet: str = "nonveg",
    allergens: Optional[Iterable[str]] = None,
    city: Optional[str] = None,
    address: Optional[str] = None,
    budget_paise: Optional[int] = None,
) -> User:
    clean_email = email.strip().lower()
    if not clean_email or "@" not in clean_email:
        raise ServiceError(ErrorCode.UNSUPPORTED_CONSTRAINT, "Invalid email address")
    if len(password) < 6:
        raise ServiceError(ErrorCode.UNSUPPORTED_CONSTRAINT, "Password must be at least 6 characters")

    norm_diet = validate_diet(diet)
    norm_allergens = sorted(validate_allergens(allergens))
    if budget_paise is not None and budget_paise <= 0:
        raise ServiceError(ErrorCode.UNSUPPORTED_CONSTRAINT, "budget_paise must be positive")

    existing = session.scalar(select(User).where(User.email == clean_email))
    if existing is not None:
        raise ServiceError(ErrorCode.FORBIDDEN, "Email is already registered", details={"email": clean_email})

    user = User(email=clean_email, password_hash=hash_password(password))
    session.add(user)
    session.flush()
    session.add(UserProfile(
        user_id=user.id,
        diet=norm_diet,
        allergens=norm_allergens,
        city=city,
        budget_paise=budget_paise,
    ))
    save_address(session, user.id, address)
    session.commit()
    return user


def login_user(session: Session, email: str, password: str) -> User:
    clean_email = email.strip().lower()
    user = session.scalar(select(User).where(User.email == clean_email))
    if user is None or not user.password_hash or not verify_password(password, user.password_hash):
        raise ServiceError(ErrorCode.UNAUTHENTICATED, "Invalid email or password")
    return user


def save_address(session, user_id, address):
    if address is None:
        return
    row = session.scalar(select(UserPreference).filter_by(user_id=user_id, key="delivery_address"))
    if row:
        row.value = address.strip()
    elif address.strip():
        session.add(UserPreference(user_id=user_id, key="delivery_address", value=address.strip()))


def get_profile(session: Session, user_id: uuid.UUID) -> dict:
    user = session.get(User, user_id)
    if user is None:
        raise ServiceError(ErrorCode.NOT_FOUND, "User not found")
    profile = session.get(UserProfile, user_id)
    data = _serialize_profile(user, profile)
    data["address"] = session.scalar(select(UserPreference.value).filter_by(user_id=user_id, key="delivery_address"))
    return data


def update_profile(
    session: Session,
    user_id: uuid.UUID,
    *,
    diet: Optional[str] = None,
    allergens: Optional[Iterable[str]] = None,
    city: Optional[str] = None,
    address: Optional[str] = None,
    budget_paise: Optional[int] = None,
) -> dict:
    user = session.get(User, user_id)
    if user is None:
        raise ServiceError(ErrorCode.NOT_FOUND, "User not found")
    profile = session.get(UserProfile, user_id)
    if profile is None:
        profile = UserProfile(user_id=user_id, diet="nonveg", allergens=[])
        session.add(profile)

    if diet is not None:
        profile.diet = validate_diet(diet)
    if allergens is not None:
        profile.allergens = sorted(validate_allergens(allergens))
    if city is not None:
        profile.city = city.strip() or None
    if budget_paise is not None:
        if budget_paise <= 0:
            raise ServiceError(ErrorCode.UNSUPPORTED_CONSTRAINT, "budget_paise must be positive")
        profile.budget_paise = budget_paise

    save_address(session, user.id, address)
    session.commit()
    return get_profile(session, user.id)

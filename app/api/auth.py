"""Bearer-token authentication storing only SHA-256 hashes."""
import hashlib
import os
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import Depends, Header
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import AccessToken, User
from app.db.session import get_db
from app.services.errors import ErrorCode, ServiceError

TOKEN_TTL_HOURS = 24


def hash_access_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def enable_eval_tokens() -> bool:
    return os.environ.get("ENABLE_EVAL_TOKENS", "false").strip().lower() == "true"


def issue_access_token(session: Session, user_id: uuid.UUID, ttl_hours: int = TOKEN_TTL_HOURS) -> tuple[str, datetime]:
    """Generate an opaque token, persist only its SHA-256 hash, return (raw_token, expires_at)."""
    raw_token = secrets.token_urlsafe(32)
    expires_at = datetime.now(timezone.utc) + timedelta(hours=ttl_hours)
    session.add(AccessToken(
        token_hash=hash_access_token(raw_token),
        user_id=user_id,
        expires_at=expires_at,
    ))
    session.commit()
    return raw_token, expires_at


def get_current_user(
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> User:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise ServiceError(ErrorCode.UNAUTHENTICATED, "Missing or invalid Authorization header")
    raw_token = authorization.split(" ", 1)[1].strip()
    if not raw_token:
        raise ServiceError(ErrorCode.UNAUTHENTICATED, "Empty bearer token")

    token_hash = hash_access_token(raw_token)
    record = db.scalar(select(AccessToken).where(AccessToken.token_hash == token_hash))
    if record is None:
        raise ServiceError(ErrorCode.UNAUTHENTICATED, "Invalid access token")

    expires_at = record.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= datetime.now(timezone.utc):
        raise ServiceError(ErrorCode.UNAUTHENTICATED, "Access token expired")

    user = db.get(User, record.user_id)
    if user is None:
        raise ServiceError(ErrorCode.UNAUTHENTICATED, "User not found for token")
    return user

"""Service layer error codes and exception type."""
from enum import Enum
from typing import Any, Optional


class ErrorCode(str, Enum):
    ALLERGEN_CONFLICT = "ALLERGEN_CONFLICT"
    DIET_CONFLICT = "DIET_CONFLICT"
    RESTAURANT_CLOSED = "RESTAURANT_CLOSED"
    ONE_RESTAURANT_ONLY = "ONE_RESTAURANT_ONLY"
    BUDGET_EXCEEDED = "BUDGET_EXCEEDED"
    CONFIRMATION_REQUIRED = "CONFIRMATION_REQUIRED"
    CONFIRMATION_STALE = "CONFIRMATION_STALE"
    HIGH_VALUE_ACK_REQUIRED = "HIGH_VALUE_ACK_REQUIRED"
    UNSUPPORTED_CONSTRAINT = "UNSUPPORTED_CONSTRAINT"
    NOT_FOUND = "NOT_FOUND"
    FORBIDDEN = "FORBIDDEN"
    UNAUTHENTICATED = "UNAUTHENTICATED"


class ServiceError(Exception):
    """Domain error carrying one of the canonical ErrorCode values."""

    def __init__(
        self,
        code: ErrorCode,
        message: str,
        details: Optional[dict[str, Any]] = None,
    ) -> None:
        super().__init__(message)
        self.code = ErrorCode(code)
        self.message = message
        self.details: dict[str, Any] = details or {}

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {"code": self.code.value, "message": self.message}
        if self.details:
            payload["details"] = self.details
        return payload

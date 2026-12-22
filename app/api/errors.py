"""HTTP mapping for ServiceError."""
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.services.errors import ErrorCode, ServiceError

ERROR_STATUS_MAP: dict[ErrorCode, int] = {
    ErrorCode.UNAUTHENTICATED: 401,
    ErrorCode.FORBIDDEN: 403,
    ErrorCode.NOT_FOUND: 404,
    ErrorCode.CONFIRMATION_REQUIRED: 400,
    ErrorCode.HIGH_VALUE_ACK_REQUIRED: 400,
    ErrorCode.UNSUPPORTED_CONSTRAINT: 400,
    ErrorCode.ONE_RESTAURANT_ONLY: 409,
    ErrorCode.CONFIRMATION_STALE: 409,
    ErrorCode.RESTAURANT_CLOSED: 409,
    ErrorCode.ALLERGEN_CONFLICT: 422,
    ErrorCode.DIET_CONFLICT: 422,
    ErrorCode.BUDGET_EXCEEDED: 422,
}


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(ServiceError)
    async def service_error_handler(_request: Request, exc: ServiceError) -> JSONResponse:
        status_code = ERROR_STATUS_MAP.get(exc.code, 400)
        return JSONResponse(status_code=status_code, content={"error": exc.to_dict()})

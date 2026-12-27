"""FastAPI application entrypoint for Twiggy Genie.

Single process serving REST (/api) and MCP (/mcp) over app/services/.
"""
import os

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

load_dotenv()

from app.api.errors import register_exception_handlers
from app.api.routes import router as api_router
from app.mcp.server import mcp_router


def _allowed_origins() -> list[str]:
    raw = os.environ.get(
        "CORS_ORIGINS",
        "https://twiggy-genie-nu-topaz.vercel.app,http://localhost:3000"
    )
    return [o.strip().rstrip("/") for o in raw.split(",") if o.strip()]


def create_app() -> FastAPI:
    app = FastAPI(title="Twiggy Genie API", version="0.2.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_allowed_origins(),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    register_exception_handlers(app)

    @app.get("/health")
    def root_health() -> dict:
        return {"status": "ok"}

    app.include_router(api_router, prefix="/api")
    app.include_router(mcp_router, prefix="/mcp")
    return app


app = create_app()

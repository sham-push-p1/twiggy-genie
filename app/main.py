"""FastAPI application entrypoint for Twiggy Genie.

Single process serving REST (/api) and MCP (/mcp) over app/services/.
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.errors import register_exception_handlers
from app.api.routes import router as api_router
from app.mcp.server import mcp_router


def create_app() -> FastAPI:
    app = FastAPI(title="Twiggy Genie API", version="0.2.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:3000",
            "http://127.0.0.1:3000",
        ],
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

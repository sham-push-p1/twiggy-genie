"""HTTP JSON-RPC 2.0 MCP endpoint mounted at /mcp with bearer authentication."""
import json
from typing import Any, Optional

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.api.auth import get_current_user
from app.db.models import User
from app.db.session import get_db
from app.mcp.registry import call_tool, list_tools_metadata
from app.services.errors import ServiceError

mcp_router = APIRouter()

MCP_PROTOCOL_VERSION = "2024-11-05"


def _jsonrpc_result(req_id: Any, result: dict[str, Any]) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": req_id, "result": result}


def _jsonrpc_error(req_id: Any, code: int, message: str, data: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    err: dict[str, Any] = {"code": code, "message": message}
    if data is not None:
        err["data"] = data
    return {"jsonrpc": "2.0", "id": req_id, "error": err}


@mcp_router.post("")
@mcp_router.post("/")
async def handle_mcp(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> JSONResponse:
    try:
        payload = await request.json()
    except Exception:
        return JSONResponse(status_code=400, content=_jsonrpc_error(None, -32700, "Invalid JSON"))

    req_id = payload.get("id")
    method = payload.get("method")
    params = payload.get("params") or {}

    if method == "initialize":
        return JSONResponse(
            content=_jsonrpc_result(
                req_id,
                {
                    "protocolVersion": MCP_PROTOCOL_VERSION,
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "twiggy-genie-mcp", "version": "0.1.0"},
                },
            )
        )

    if method == "notifications/initialized":
        return JSONResponse(status_code=204, content=None)

    if method == "tools/list":
        return JSONResponse(content=_jsonrpc_result(req_id, {"tools": list_tools_metadata()}))

    if method == "tools/call":
        name = params.get("name")
        arguments = params.get("arguments") or {}
        if not name:
            return JSONResponse(content=_jsonrpc_error(req_id, -32602, "Missing tool name"))
        try:
            data = call_tool(db, user, name, arguments)
            return JSONResponse(
                content=_jsonrpc_result(
                    req_id,
                    {
                        "content": [{"type": "text", "text": json.dumps(data)}],
                        "structuredContent": data,
                        "isError": False,
                    },
                )
            )
        except ServiceError as exc:
            err_payload = exc.to_dict()
            return JSONResponse(
                content=_jsonrpc_result(
                    req_id,
                    {
                        "content": [{"type": "text", "text": json.dumps({"error": err_payload})}],
                        "structuredContent": {"error": err_payload},
                        "isError": True,
                    },
                )
            )

    return JSONResponse(content=_jsonrpc_error(req_id, -32601, f"Method not found: {method!r}"))

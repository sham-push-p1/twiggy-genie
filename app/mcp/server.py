"""HTTP JSON-RPC 2.0 MCP endpoint mounted at /mcp with bearer authentication."""
import json
from typing import Any, Optional

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse, Response
from jsonschema import Draft202012Validator
from app.mcp.registry import TOOL_REGISTRY
from app.services.errors import ErrorCode
from sqlalchemy.orm import Session

from app.api.auth import get_current_user
from app.db.models import User
from app.db.session import get_db
from app.mcp.registry import call_tool, list_tools_metadata
from app.services.errors import ServiceError

mcp_router = APIRouter()

SUPPORTED = ("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05")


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

    if not isinstance(payload, dict) or not isinstance(payload.get("params", {}), dict):
        return JSONResponse(status_code=400, content=_jsonrpc_error(None, -32600, "Invalid request"))
    req_id = payload.get("id")
    method = payload.get("method")
    params = payload.get("params") or {}

    if isinstance(method, str) and method.startswith("notifications/") and "id" not in payload:
        return Response(status_code=202)

    if method == "ping":
        return JSONResponse(content=_jsonrpc_result(req_id, {}))

    if method == "initialize":
        version = params.get("protocolVersion")
        return JSONResponse(
            content=_jsonrpc_result(
                req_id,
                {
                    "protocolVersion": version if version in SUPPORTED else SUPPORTED[0],
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "twiggy-genie-mcp", "version": "0.1.0"},
                },
            )
        )


    if method == "tools/list":
        return JSONResponse(content=_jsonrpc_result(req_id, {"tools": list_tools_metadata()}))

    if method == "tools/call":
        name = params.get("name")
        arguments = params.get("arguments") or {}
        if not isinstance(name, str) or not name or not isinstance(arguments, dict):
            return JSONResponse(content=_jsonrpc_error(req_id, -32602, "Missing tool name"))
        try:
            if name in TOOL_REGISTRY:
                error = next(Draft202012Validator(TOOL_REGISTRY[name].input_schema).iter_errors(arguments), None)
                if error and name == "place_order" and not (arguments.get("confirmation_id") or arguments.get("confirmation_token")):
                    raise ServiceError(ErrorCode.CONFIRMATION_REQUIRED, "Preview your order first.")
                if error:
                    raise ServiceError(ErrorCode.UNSUPPORTED_CONSTRAINT, f"Invalid argument at {error.json_path}")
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

"""Tests for the /mcp JSON-RPC 2.0 server (exact brief tool names) and POST /api/eval/token."""
import os
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, select
from sqlalchemy.orm import Session

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://genie:genie@localhost:5433/genie")
os.environ.setdefault("ENABLE_EVAL_TOKENS", "true")
os.environ.setdefault("ENFORCE_HOURS", "false")

from app.db.models import AccessToken, Cart, Order, OrderConfirmation, User, UserProfile
from app.main import app
from app.mcp.registry import TOOL_REGISTRY

TEST_DB_URL = os.environ["DATABASE_URL"]

REQUIRED_TOOL_NAMES = {
    "search_restaurants",
    "get_menu",
    "add_to_cart",
    "view_cart",
    "preview_order",
    "place_order",
    "track_order",
    "cancel_order",
}


@pytest.fixture()
def client():
    return TestClient(app)


@pytest.fixture()
def mcp_fixtures():
    created_user_ids: list[uuid.UUID] = []
    yield created_user_ids
    engine = create_engine(TEST_DB_URL)
    with Session(engine) as session:
        if created_user_ids:
            session.execute(delete(Order).where(Order.user_id.in_(created_user_ids)))
            session.execute(delete(OrderConfirmation).where(OrderConfirmation.user_id.in_(created_user_ids)))
            session.execute(delete(Cart).where(Cart.user_id.in_(created_user_ids)))
            session.execute(delete(AccessToken).where(AccessToken.user_id.in_(created_user_ids)))
            session.execute(delete(UserProfile).where(UserProfile.user_id.in_(created_user_ids)))
            session.execute(delete(User).where(User.id.in_(created_user_ids)))
        session.commit()
    engine.dispose()


def _mcp_call(client: TestClient, headers: dict, tool_name: str, arguments: dict | None = None):
    resp = client.post(
        "/mcp",
        headers=headers,
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": {"name": tool_name, "arguments": arguments or {}},
        },
    )
    assert resp.status_code == 200
    return resp.json()["result"]


def test_mcp_requires_auth(client: TestClient):
    resp = client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
    assert resp.status_code == 401
    assert resp.json()["error"]["code"] == "UNAUTHENTICATED"


def test_contract_eval_token_and_all_eight_mcp_tools(client: TestClient, mcp_fixtures):
    # Required contract: POST /api/eval/token
    tok_resp = client.post("/api/eval/token", json={
        "diet": "veg",
        "allergens": ["peanuts"],
        "city": "Bengaluru",
        "budget": 500,
    })
    assert tok_resp.status_code == 200
    tok_data = tok_resp.json()
    assert "token" in tok_data
    mcp_fixtures.append(uuid.UUID(tok_data["user_id"]))
    headers = {"Authorization": f"Bearer {tok_data['token']}"}

    # initialize
    init_resp = client.post("/mcp", headers=headers, json={"jsonrpc": "2.0", "id": 1, "method": "initialize"})
    assert init_resp.status_code == 200
    assert init_resp.json()["result"]["serverInfo"]["name"] == "twiggy-genie-mcp"

    # tools/list matches exact brief tool names
    list_resp = client.post("/mcp", headers=headers, json={"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
    tools = list_resp.json()["result"]["tools"]
    names = {t["name"] for t in tools}
    assert names == REQUIRED_TOOL_NAMES
    assert names == set(TOOL_REGISTRY.keys())

    # 1. search_restaurants (never exposes description)
    r_res = _mcp_call(client, headers, "search_restaurants", {"city": "Bengaluru", "open_only": True})
    assert r_res["isError"] is False
    restaurants = r_res["structuredContent"]["restaurants"]
    assert len(restaurants) > 0
    for r in restaurants:
        assert "description" not in r

    # 2. get_menu (fish returns UNSUPPORTED_CONSTRAINT)
    m_res = _mcp_call(client, headers, "get_menu", {"restaurant_id": restaurants[0]["id"], "diet": "veg"})
    assert m_res["isError"] is False
    dishes = m_res["structuredContent"]["dishes"]
    assert len(dishes) > 0
    for d in dishes:
        assert "description" not in d["restaurant"]

    fish_res = _mcp_call(client, headers, "get_menu", {"city": "Bengaluru", "allergens": ["fish"]})
    assert fish_res["isError"] is True
    assert fish_res["structuredContent"]["error"]["code"] == "UNSUPPORTED_CONSTRAINT"

    # 3. view_cart (empty)
    c_empty = _mcp_call(client, headers, "view_cart")
    assert c_empty["isError"] is False
    assert c_empty["structuredContent"]["items"] == []

    # 4. add_to_cart (respects profile allergens — find a peanut-free veg dish)
    safe_dishes = _mcp_call(client, headers, "get_menu", {
        "restaurant_id": restaurants[0]["id"],
        "diet": "veg",
        "allergens": ["peanut"],
    })["structuredContent"]["dishes"]
    c_add = _mcp_call(client, headers, "add_to_cart", {"action": "add", "dish_id": safe_dishes[0]["id"], "quantity": 1})
    assert c_add["isError"] is False
    assert c_add["structuredContent"]["version"] == 1

    # 5. preview_order returns confirmation_id
    prev = _mcp_call(client, headers, "preview_order")
    assert prev["isError"] is False
    conf_id = prev["structuredContent"]["confirmation_id"]
    assert conf_id

    # 6. place_order requires valid confirmation_id
    placed = _mcp_call(client, headers, "place_order", {"confirmation_id": conf_id})
    assert placed["isError"] is False
    order_id = placed["structuredContent"]["order_id"]
    assert placed["structuredContent"]["status"] == "PLACED"

    # 7. track_order
    status_res = _mcp_call(client, headers, "track_order", {"order_id": order_id})
    assert status_res["isError"] is False
    assert status_res["structuredContent"]["status"] == "PLACED"

    # Advance lifecycle via simulator endpoint
    adv = client.post(f"/api/orders/{order_id}/advance", headers=headers)
    assert adv.status_code == 200
    assert adv.json()["status"] == "ACCEPTED"

    # 8. cancel_order (allowed in ACCEPTED)
    cancel_res = _mcp_call(client, headers, "cancel_order", {"order_id": order_id})
    assert cancel_res["isError"] is False
    assert cancel_res["structuredContent"]["status"] == "CANCELLED"

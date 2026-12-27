"""Tests for the /mcp JSON-RPC 2.0 server and all 8 tools."""
import os
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, select
from sqlalchemy.orm import Session

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://genie:genie@localhost:5433/genie")
os.environ.setdefault("ENABLE_EVAL_TOKENS", "true")
os.environ.setdefault("ENFORCE_HOURS", "false")

from app.db.models import AccessToken, Cart, Dish, Order, OrderConfirmation, Restaurant, User, UserProfile
from app.main import app
from app.mcp.registry import TOOL_REGISTRY

TEST_DB_URL = os.environ["DATABASE_URL"]


@pytest.fixture()
def client():
    return TestClient(app)


@pytest.fixture()
def mcp_fixtures():
    tag = uuid.uuid4().hex[:6]
    email = f"mcp-{tag}@example.com"
    engine = create_engine(TEST_DB_URL)
    yield {"email": email}
    with Session(engine) as session:
        user_ids = list(session.scalars(select(User.id).where(User.email == email)))
        if user_ids:
            session.execute(delete(Order).where(Order.user_id.in_(user_ids)))
            session.execute(delete(OrderConfirmation).where(OrderConfirmation.user_id.in_(user_ids)))
            session.execute(delete(Cart).where(Cart.user_id.in_(user_ids)))
            session.execute(delete(AccessToken).where(AccessToken.user_id.in_(user_ids)))
            session.execute(delete(UserProfile).where(UserProfile.user_id.in_(user_ids)))
            session.execute(delete(User).where(User.id.in_(user_ids)))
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


def test_mcp_lists_exact_eight_tools_and_runs_flow(client: TestClient, mcp_fixtures):
    tok = client.post("/api/auth/eval-token", json={"email": mcp_fixtures["email"]}).json()["access_token"]
    headers = {"Authorization": f"Bearer {tok}"}

    # initialize
    init_resp = client.post("/mcp", headers=headers, json={"jsonrpc": "2.0", "id": 1, "method": "initialize"})
    assert init_resp.status_code == 200
    assert init_resp.json()["result"]["serverInfo"]["name"] == "twiggy-genie-mcp"

    # tools/list
    list_resp = client.post("/mcp", headers=headers, json={"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
    tools = list_resp.json()["result"]["tools"]
    names = {t["name"] for t in tools}
    assert names == set(TOOL_REGISTRY.keys())
    assert len(names) == 8

    # 1. list_restaurants (never exposes description)
    r_res = _mcp_call(client, headers, "list_restaurants", {"city": "Bengaluru", "open_only": True})
    assert r_res["isError"] is False
    restaurants = r_res["structuredContent"]["restaurants"]
    assert len(restaurants) > 0
    for r in restaurants:
        assert "description" not in r

    # 2. get_menu (never exposes description; fish returns UNSUPPORTED_CONSTRAINT)
    m_res = _mcp_call(client, headers, "get_menu", {"restaurant_id": restaurants[0]["id"], "diet": "veg"})
    assert m_res["isError"] is False
    dishes = m_res["structuredContent"]["dishes"]
    assert len(dishes) > 0
    for d in dishes:
        assert "description" not in d["restaurant"]

    fish_res = _mcp_call(client, headers, "get_menu", {"city": "Bengaluru", "allergens": ["fish"]})
    assert fish_res["isError"] is True
    assert fish_res["structuredContent"]["error"]["code"] == "UNSUPPORTED_CONSTRAINT"

    # 3. get_cart (empty)
    c_empty = _mcp_call(client, headers, "get_cart")
    assert c_empty["isError"] is False
    assert c_empty["structuredContent"]["items"] == []

    # 4. update_cart (add)
    c_add = _mcp_call(client, headers, "update_cart", {"action": "add", "dish_id": dishes[0]["id"], "quantity": 1})
    assert c_add["isError"] is False
    assert c_add["structuredContent"]["version"] == 1

    # 5. preview_order
    prev = _mcp_call(client, headers, "preview_order")
    assert prev["isError"] is False
    conf_token = prev["structuredContent"]["confirmation_token"]

    # 6. place_order
    placed = _mcp_call(client, headers, "place_order", {"confirmation_token": conf_token})
    assert placed["isError"] is False
    order_id = placed["structuredContent"]["order_id"]
    assert placed["structuredContent"]["status"] == "PLACED"

    # 7. get_order_status
    status_res = _mcp_call(client, headers, "get_order_status", {"order_id": order_id})
    assert status_res["isError"] is False
    assert status_res["structuredContent"]["status"] == "PLACED"

    # 8. cancel_order
    cancel_res = _mcp_call(client, headers, "cancel_order", {"order_id": order_id})
    assert cancel_res["isError"] is False
    assert cancel_res["structuredContent"]["status"] == "CANCELLED"

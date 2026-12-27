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
    result = resp.json()["result"]
    if not result["isError"]:
        from jsonschema import validate
        from app.mcp.schemas import OUTPUTS
        validate(result["structuredContent"], OUTPUTS[tool_name])
    return result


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

def _account(client, created, **profile):
    response = client.post("/api/eval/token", json=profile).json()
    created.append(uuid.UUID(response["user_id"]))
    return {"Authorization": "Bearer " + response["token"]}


def test_deadline_and_profile_guardrails(client, mcp_fixtures):
    h = _account(client, mcp_fixtures, city="Bengaluru", diet="veg", allergens=["peanut"], budget=500)
    menu = _mcp_call(client, h, "get_menu", {"city": "Bengaluru", "max_eta_minutes": 30})["structuredContent"]["dishes"]
    assert menu and all(d["eta_minutes"] <= 30 and d["veg_type"] == "veg" and "peanut" not in d["allergens"] for d in menu)
    r = client.post("/api/chat", headers=h, json={"message": "order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian"}).json()
    assert r["preview"]["eta_minutes"] <= 30 and r["preview"]["bill"]["total_paise"] <= 30000
    assert r["needs_confirmation"] and not r["order"]
    original = _mcp_call(client, h, "view_cart")["structuredContent"]
    dish = original["items"][0]["dish_id"]
    too_many = _mcp_call(client, h, "add_to_cart", {"dish_id": dish, "quantity": 100, "budget_paise": 9999999})
    assert too_many["isError"]
    assert _mcp_call(client, h, "view_cart")["structuredContent"] == original


def test_screenshot_followup_and_stream(client, mcp_fixtures):
    import json
    h = _account(client, mcp_fixtures, city="Chennai", diet="jain", budget=500)
    def chat(text, **args):
        response = client.post("/api/chat/stream", headers=h, json={"message": text, **args})
        events = [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]
        assert events[-1]["kind"] == "result"
        assert any(e["kind"] == "text" for e in events)
        return events[-1]["data"]

    suggestions = chat("something spicy")
    ids = [d["id"] for d in suggestions["alternatives"]]
    assert ids and chat("currently my cart")["tool_calls"] == ["view_cart"]
    match = chat("order me sprout chaat", suggested_ids=ids)
    assert match["needs_confirmation"] and "Sprouts Chaat" in match["preview"]["items"][0]["name"]
    assert match["selected_dish"]["id"] in ids
    assert not match["order"]
    order = chat("yes", pending_confirmation_token=match["preview"]["confirmation_token"])
    assert order["status"] == "order_placed"
    usual = chat("my usual")
    assert usual["alternatives"][0]["id"] == match["selected_dish"]["id"]
    assert not usual["preview"]


def test_shared_basket_and_address(client, mcp_fixtures):
    host, guest = [_account(client, mcp_fixtures, city="Chennai", diet="jain", budget=500) for _ in range(2)]
    address = "12 Example Road"
    client.put("/api/profile", headers=host, json={"address": address})
    assert client.get("/api/profile", headers=host).json()["address"] == address
    assert not client.get("/api/profile", headers=guest).json()["address"]
    dish = _mcp_call(client, host, "get_menu", {"city": "Chennai", "max_price_paise": 30000})["structuredContent"]["dishes"][0]
    group = client.post("/api/groups/new/" + dish["restaurant_id"], headers=host).json()
    path = "/api/groups/" + group["id"]
    assert client.post(path + "/items/" + dish["id"], headers=guest).is_success
    assert len(client.get(path, headers=host).json()["items"]) == 1
    assert not client.post(path + "/finish/accept?count=1", headers=guest).is_success
    assert not _mcp_call(client, host, "view_cart")["structuredContent"]["items"]
    assert client.post(path + "/finish/accept?count=1", headers=host).is_success
    assert not client.get(path, headers=guest).is_success
    assert _mcp_call(client, host, "preview_order")["structuredContent"]["address_snapshot"]["label"] == address

def test_profile_is_a_floor_and_address_changes_need_new_preview(client, mcp_fixtures):
    h = _account(client, mcp_fixtures, diet="veg", city="Chennai", budget=500, allergens=["peanut"])
    menu = client.get("/api/dishes?city=Chennai").json()
    for dish in (next(d for d in menu if d["veg_type"] == "nonveg"),
                 next(d for d in menu if d["veg_type"] == "veg" and "peanut" in d["allergens"])):
        res = _mcp_call(client, h, "add_to_cart", {"dish_id": dish["id"], "diet": "nonveg", "allergens": []})
        assert res["isError"]
    assert not _mcp_call(client, h, "view_cart")["structuredContent"]["items"]
    match = _mcp_call(client, h, "get_menu", {"city": "Chennai", "max_price_paise": 30000})["structuredContent"]["dishes"][0]
    assert not _mcp_call(client, h, "add_to_cart", {"dish_id": match["id"]})["isError"]
    preview = _mcp_call(client, h, "preview_order")["structuredContent"]
    client.put("/api/profile", headers=h, json={"address": "New test address"})
    placed = _mcp_call(client, h, "place_order", {"confirmation_id": preview["confirmation_id"]})
    assert placed["structuredContent"]["error"]["code"] == "CONFIRMATION_STALE"


def test_choice_and_quantity_budget(client, mcp_fixtures):
    h = _account(client, mcp_fixtures, diet="jain", city="Chennai", budget=500)
    def say(message, **args):
        return client.post("/api/chat", json={"message": message, **args}, headers=h).json()
    picks = say("show me something mild under 400")["alternatives"]
    ids = [d["id"] for d in picks]
    first = say("order the first one", suggested_ids=ids)
    assert first["preview"]["items"][0]["dish_id"] == ids[0]
    edit = say("make it 5 under 100", last_dish_id=ids[0])
    assert not edit.get("preview")
    cart = _mcp_call(client, h, "view_cart")["structuredContent"]
    assert cart["items"][0]["quantity"] == 1

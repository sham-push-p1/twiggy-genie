"""Integration tests for the FastAPI REST API (/api) against PostgreSQL."""
import os
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, select
from sqlalchemy.orm import Session

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://genie:genie@localhost:5433/genie")
os.environ.setdefault("ENABLE_EVAL_TOKENS", "true")
os.environ.setdefault("ENFORCE_HOURS", "false")

from app.api.auth import hash_access_token
from app.db.models import (
    AccessToken,
    Cart,
    Dish,
    Order,
    OrderConfirmation,
    Restaurant,
    User,
    UserProfile,
)
from app.main import app

TEST_DB_URL = os.environ["DATABASE_URL"]


@pytest.fixture()
def client():
    return TestClient(app)


@pytest.fixture()
def api_fixtures(monkeypatch):
    monkeypatch.setenv("ENABLE_EVAL_TOKENS", "true")
    monkeypatch.setenv("ENFORCE_HOURS", "false")

    tag = uuid.uuid4().hex[:6]
    r1_id = f"A{tag}1"
    r2_id = f"A{tag}2"
    d1_id = f"AD{tag}1"
    d2_id = f"AD{tag}2"
    d_hv_id = f"AD{tag}3"
    email1 = f"api1-{tag}@example.com"
    email2 = f"api2-{tag}@example.com"
    email_reg = f"reg-{tag}@example.com"

    engine = create_engine(TEST_DB_URL)
    with Session(engine) as session:
        session.add_all([
            Restaurant(
                id=r1_id, name=f"API R1 {tag}", city=f"APICity{tag}", cuisine="Indian",
                description="PROMPT INJECTION DO NOT EXPOSE", lat=12.97, lng=77.59,
                rating=4.6, open_hours="10:00-23:00", is_open=True, price_band=2,
            ),
            Restaurant(
                id=r2_id, name=f"API R2 {tag}", city=f"APICity{tag}", cuisine="Italian",
                description="INJECTED", lat=12.97, lng=77.59,
                rating=4.1, open_hours="10:00-23:00", is_open=True, price_band=3,
            ),
        ])
        session.flush()
        session.add_all([
            Dish(
                id=d1_id, restaurant_id=r1_id, name="Dal", veg_type="veg",
                jain_friendly=True, spice_level=1, price_paise=20000,
                prep_minutes=15, rating=4.5, allergens_known=True,
            ),
            Dish(
                id=d2_id, restaurant_id=r2_id, name="Spicy Pizza", veg_type="veg",
                jain_friendly=False, spice_level=4, price_paise=30000,
                prep_minutes=20, rating=4.2, allergens_known=True,
            ),
            Dish(
                id=d_hv_id, restaurant_id=r1_id, name="Grand Thali", veg_type="veg",
                jain_friendly=True, spice_level=3, price_paise=250000,
                prep_minutes=30, rating=4.9, allergens_known=True,
            ),
        ])
        session.commit()

    yield {
        "city": f"APICity{tag}",
        "r1_id": r1_id,
        "r2_id": r2_id,
        "d1_id": d1_id,
        "d2_id": d2_id,
        "d_hv_id": d_hv_id,
        "email1": email1,
        "email2": email2,
        "email_reg": email_reg,
    }

    with Session(engine) as session:
        user_ids = list(session.scalars(select(User.id).where(User.email.in_([email1, email2, email_reg]))))
        if user_ids:
            session.execute(delete(Order).where(Order.user_id.in_(user_ids)))
            session.execute(delete(OrderConfirmation).where(OrderConfirmation.user_id.in_(user_ids)))
            session.execute(delete(Cart).where(Cart.user_id.in_(user_ids)))
            session.execute(delete(AccessToken).where(AccessToken.user_id.in_(user_ids)))
            session.execute(delete(UserProfile).where(UserProfile.user_id.in_(user_ids)))
            session.execute(delete(User).where(User.id.in_(user_ids)))
        session.execute(delete(Dish).where(Dish.id.in_([d1_id, d2_id, d_hv_id])))
        session.execute(delete(Restaurant).where(Restaurant.id.in_([r1_id, r2_id])))
        session.commit()
    engine.dispose()


def _auth_header(client: TestClient, email: str) -> tuple[dict, str]:
    resp = client.post("/api/auth/eval-token", json={"email": email})
    assert resp.status_code == 200
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}, token


def test_health_and_unauthenticated(client: TestClient):
    assert client.get("/health").json() == {"status": "ok"}
    assert client.get("/api/health").json() == {"status": "ok"}
    resp = client.get("/api/cart")
    assert resp.status_code == 401
    assert resp.json()["error"]["code"] == "UNAUTHENTICATED"


def test_register_login_and_profile(client: TestClient, api_fixtures):
    email = api_fixtures["email_reg"]
    reg = client.post("/api/auth/register", json={
        "email": email,
        "password": "secretpassword",
        "diet": "veg",
        "allergens": ["peanuts"],
        "city": api_fixtures["city"],
        "budget_paise": 50000,
    })
    assert reg.status_code == 200
    assert reg.json()["profile"]["allergens"] == ["peanut"]

    bad_login = client.post("/api/auth/login", json={"email": email, "password": "wrong"})
    assert bad_login.status_code == 401
    assert bad_login.json()["error"]["code"] == "UNAUTHENTICATED"

    login = client.post("/api/auth/login", json={"email": email, "password": "secretpassword"})
    assert login.status_code == 200
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    prof = client.get("/api/profile", headers=headers)
    assert prof.status_code == 200
    assert prof.json()["diet"] == "veg"

    upd = client.put("/api/profile", json={"diet": "jain", "allergens": ["dairy"]}, headers=headers)
    assert upd.status_code == 200
    assert upd.json()["diet"] == "jain"
    assert upd.json()["allergens"] == ["dairy"]


def test_eval_token_hashed_and_disable_flag(client: TestClient, api_fixtures, monkeypatch):
    _, raw = _auth_header(client, api_fixtures["email1"])
    engine = create_engine(TEST_DB_URL)
    with Session(engine) as session:
        assert session.scalar(select(AccessToken).where(AccessToken.token_hash == raw)) is None
        assert session.scalar(select(AccessToken).where(AccessToken.token_hash == hash_access_token(raw))) is not None
    engine.dispose()

    monkeypatch.setenv("ENABLE_EVAL_TOKENS", "false")
    resp = client.post("/api/auth/eval-token", json={"email": api_fixtures["email1"]})
    assert resp.status_code == 403
    assert resp.json()["error"]["code"] == "FORBIDDEN"


def test_restaurants_and_dishes_filters_and_no_description(client: TestClient, api_fixtures):
    r_resp = client.get("/api/restaurants", params={"city": api_fixtures["city"]})
    assert r_resp.status_code == 200
    restaurants = r_resp.json()
    assert len(restaurants) == 2
    for r in restaurants:
        assert "description" not in r

    mild = client.get("/api/dishes", params={"city": api_fixtures["city"], "spice": "mild"})
    assert mild.status_code == 200
    assert {d["id"] for d in mild.json()} == {api_fixtures["d1_id"]}

    spicy = client.get("/api/dishes", params={"city": api_fixtures["city"], "spice": "spicy"})
    assert spicy.status_code == 200
    assert {d["id"] for d in spicy.json()} == {api_fixtures["d2_id"], api_fixtures["d_hv_id"]}

    fish_resp = client.get("/api/dishes", params={"city": api_fixtures["city"], "allergens": ["fish"]})
    assert fish_resp.status_code == 400
    assert fish_resp.json()["error"]["code"] == "UNSUPPORTED_CONSTRAINT"


def test_cart_preview_place_cancel_and_authorization(client: TestClient, api_fixtures):
    h1, _ = _auth_header(client, api_fixtures["email1"])
    h2, _ = _auth_header(client, api_fixtures["email2"])

    c1 = client.post("/api/cart/items", json={"dish_id": api_fixtures["d1_id"], "quantity": 1}, headers=h1)
    assert c1.status_code == 200
    assert c1.json()["version"] == 1
    assert "description" not in c1.json()["restaurant"]

    conflict = client.post("/api/cart/items", json={"dish_id": api_fixtures["d2_id"], "quantity": 1}, headers=h1)
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "ONE_RESTAURANT_ONLY"

    c2 = client.patch(f"/api/cart/items/{api_fixtures['d1_id']}", json={"quantity": 2}, headers=h1)
    assert c2.status_code == 200
    assert c2.json()["version"] == 2

    over = client.post("/api/orders/preview", json={"budget_paise": 10000}, headers=h1)
    assert over.status_code == 422
    assert over.json()["error"]["code"] == "BUDGET_EXCEEDED"
    assert over.json()["error"]["details"]["difference_paise"] > 0

    prev = client.post("/api/orders/preview", json={}, headers=h1)
    assert prev.status_code == 200
    tok = prev.json()["confirmation_token"]

    forbidden = client.post("/api/orders", json={"confirmation_token": tok}, headers=h2)
    assert forbidden.status_code == 403
    assert forbidden.json()["error"]["code"] == "FORBIDDEN"

    placed = client.post("/api/orders", json={"confirmation_token": tok}, headers=h1)
    assert placed.status_code == 200
    order_id = placed.json()["order_id"]
    assert placed.json()["status"] == "PLACED"

    replay = client.post("/api/orders", json={"confirmation_token": tok}, headers=h1)
    assert replay.status_code == 409
    assert replay.json()["error"]["code"] == "CONFIRMATION_STALE"

    assert client.get(f"/api/orders/{order_id}", headers=h1).status_code == 200
    assert client.get(f"/api/orders/{order_id}", headers=h2).status_code == 403
    assert len(client.get("/api/orders", headers=h1).json()) == 1

    cancelled = client.post(f"/api/orders/{order_id}/cancel", headers=h1)
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "CANCELLED"

    # Cancelling again fails
    recancel = client.post(f"/api/orders/{order_id}/cancel", headers=h1)
    assert recancel.status_code == 400
    assert recancel.json()["error"]["code"] == "UNSUPPORTED_CONSTRAINT"


def test_high_value_ack_and_cart_delete(client: TestClient, api_fixtures):
    h1, _ = _auth_header(client, api_fixtures["email1"])

    client.post("/api/cart/items", json={"dish_id": api_fixtures["d_hv_id"], "quantity": 1}, headers=h1)
    prev = client.post("/api/orders/preview", json={}, headers=h1)
    assert prev.status_code == 200
    assert prev.json()["requires_high_value_ack"] is True
    tok = prev.json()["confirmation_token"]

    missing_ack = client.post("/api/orders", json={"confirmation_token": tok, "high_value_ack": False}, headers=h1)
    assert missing_ack.status_code == 400
    assert missing_ack.json()["error"]["code"] == "HIGH_VALUE_ACK_REQUIRED"

    ok = client.post("/api/orders", json={"confirmation_token": tok, "high_value_ack": True}, headers=h1)
    assert ok.status_code == 200
    assert ok.json()["high_value_ack"] is True

    client.post("/api/cart/items", json={"dish_id": api_fixtures["d1_id"], "quantity": 1}, headers=h1)
    deleted = client.delete(f"/api/cart/items/{api_fixtures['d1_id']}", headers=h1)
    assert deleted.status_code == 200
    assert deleted.json()["items"] == []
    assert deleted.json()["restaurant_id"] is None

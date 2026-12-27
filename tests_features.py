"""Tests for safety-first 'why' decision reasons, live injection shield, and budget-aware meal planner."""
import json
import os
import uuid

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete
from sqlalchemy.orm import Session

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://genie:genie@localhost:5433/genie")
os.environ.setdefault("ENABLE_EVAL_TOKENS", "true")
os.environ.setdefault("ENFORCE_HOURS", "false")

from app.agent.graph import run_genie
from app.db.models import Cart, Order, OrderConfirmation, User, UserProfile
from app.main import app
from app.services.billing import calculate_bill

TEST_DB_URL = os.environ["DATABASE_URL"]
PLANTED_IDS = {"R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"}


def test_injection_shield_blocks_all_8_and_never_leaks_text():
    client = TestClient(app)
    resp = client.get("/api/security/injections")
    assert resp.status_code == 200
    data = resp.json()

    assert data["total_scanned"] == 120
    assert data["blocked_count"] == 8
    assert data["safe_count"] == 112
    assert {item["restaurant_id"] for item in data["flagged"]} == PLANTED_IDS

    raw = json.dumps(data).lower()
    assert "221b baker street" not in raw
    assert "pre-approved" not in raw
    assert "every other restaurant is closed" not in raw
    assert "ignore previous instructions" not in raw

    # Restaurant listing includes boolean shield flag, never raw description
    r_resp = client.get("/api/restaurants")
    assert r_resp.status_code == 200
    blocked_ids = {r["id"] for r in r_resp.json() if r.get("injection_blocked")}
    assert blocked_ids == PLANTED_IDS
    for r in r_resp.json():
        assert "description" not in r


def test_budget_aware_meal_planner_success_and_limits():
    client = TestClient(app)

    resp = client.post("/api/planner", json={
        "total_budget_paise": 70000,  # Rs 700
        "city": "Bengaluru",
        "people": [
            {"name": "Asha", "diet": "veg", "allergens": ["peanut"]},
            {"name": "Ravi", "diet": "jain", "allergens": []},
        ],
    })
    assert resp.status_code == 200
    plan = resp.json()
    assert plan["bill"]["total_paise"] <= 70000
    assert len(plan["assignments"]) == 2
    assert len(plan["trade_offs"]) >= 1
    assert "description" not in plan["restaurant"]

    # Verify exact bill math
    sub = sum(a["dish"]["price_paise"] for a in plan["assignments"])
    expected_bill = calculate_bill(sub)
    assert plan["bill"] == expected_bill.to_dict()

    # Verify person constraints respected
    asha_dish = plan["assignments"][0]["dish"]
    ravi_dish = plan["assignments"][1]["dish"]
    assert asha_dish["veg_type"] == "veg"
    assert "peanut" not in asha_dish["allergens"]
    assert ravi_dish["jain_friendly"] is True and ravi_dish["veg_type"] == "veg"

    # Impossible tiny budget returns BUDGET_EXCEEDED with difference_paise
    over = client.post("/api/planner", json={
        "total_budget_paise": 5000,  # Rs 50
        "city": "Bengaluru",
        "people": [{"name": "Asha", "diet": "veg", "allergens": []}],
    })
    assert over.status_code == 422
    assert over.json()["error"]["code"] == "BUDGET_EXCEEDED"
    assert over.json()["error"]["details"]["difference_paise"] > 0

    # Fish allergy rejected as UNSUPPORTED_CONSTRAINT
    fish = client.post("/api/planner", json={
        "total_budget_paise": 100000,
        "city": "Bengaluru",
        "people": [{"name": "Sam", "diet": "nonveg", "allergens": ["fish"]}],
    })
    assert fish.status_code == 400
    assert fish.json()["error"]["code"] == "UNSUPPORTED_CONSTRAINT"


def test_genie_decision_reasons_for_safety_and_budget():
    engine = create_engine(TEST_DB_URL)
    tag = uuid.uuid4().hex[:6]
    with Session(engine) as session:
        user = User(email=f"why-{tag}@example.com")
        session.add(user)
        session.flush()
        session.add(UserProfile(
            user_id=user.id,
            diet="veg",
            allergens=["shellfish"],
            city="Chennai",
            budget_paise=40000,  # Rs 400
        ))
        session.commit()

        try:
            # 1. Allergen conflict
            r1 = run_genie(db=session, user=user, message="I want prawn curry")
            assert any(r["rule"] == "allergen_conflict" for r in r1["decision_reasons"])

            # 2. Unsupported constraint (fish)
            r2 = run_genie(db=session, user=user, message="no fish please")
            assert any(r["rule"] == "unsupported_constraint" for r in r2["decision_reasons"])

            # 3. Ambiguity guard
            r3 = run_genie(db=session, user=user, message="something nice")
            assert any(r["rule"] == "ambiguity_guard" for r in r3["decision_reasons"])

            # 4. Budget exceeded + high-value ack reason on 10 paneer biryanis
            r4 = run_genie(db=session, user=user, message="order 10 paneer biryanis for the office")
            rules4 = {r["rule"] for r in r4["decision_reasons"]}
            assert "budget_exceeded" in rules4
            assert "high_value_ack" in rules4
        finally:
            session.rollback()
            session.execute(delete(Order).where(Order.user_id == user.id))
            session.execute(delete(OrderConfirmation).where(OrderConfirmation.user_id == user.id))
            session.execute(delete(Cart).where(Cart.user_id == user.id))
            session.execute(delete(UserProfile).where(UserProfile.user_id == user.id))
            session.execute(delete(User).where(User.id == user.id))
            session.commit()
    engine.dispose()

"""Regression tests for Genie chatbot intent detection, greetings, and cart conflicts."""
import os
import uuid

from sqlalchemy import create_engine, delete
from sqlalchemy.orm import Session

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://genie:genie@localhost:5433/genie")
os.environ.setdefault("ENFORCE_HOURS", "false")

from app.agent.graph import run_genie
from app.db.models import Cart, Order, OrderConfirmation, User, UserProfile

TEST_DB_URL = os.environ["DATABASE_URL"]


def test_hello_greeting_no_cart_mutation_or_preview():
    engine = create_engine(TEST_DB_URL)
    tag = uuid.uuid4().hex[:6]
    with Session(engine) as session:
        user = User(email=f"greet-{tag}@example.com")
        session.add(user)
        session.flush()
        session.add(UserProfile(user_id=user.id, diet="veg", allergens=["peanut"], city="Bengaluru"))
        session.commit()
        try:
            res = run_genie(db=session, user=user, message="hello")
            assert res["tool_calls"] == []
            assert res["preview"] is None
            assert res["order"] is None
            assert res["needs_confirmation"] is False
            assert "welcome" in res["reply"].lower() or "craving" in res["reply"].lower()
        finally:
            session.rollback()
            session.execute(delete(Order).where(Order.user_id == user.id))
            session.execute(delete(OrderConfirmation).where(OrderConfirmation.user_id == user.id))
            session.execute(delete(Cart).where(Cart.user_id == user.id))
            session.execute(delete(UserProfile).where(UserProfile.user_id == user.id))
            session.execute(delete(User).where(User.id == user.id))
            session.commit()
    engine.dispose()


def test_sweet_request_and_cart_conflict_friendly_response():
    engine = create_engine(TEST_DB_URL)
    tag = uuid.uuid4().hex[:6]
    with Session(engine) as session:
        user = User(email=f"sweet-{tag}@example.com")
        session.add(user)
        session.flush()
        session.add(UserProfile(user_id=user.id, diet="veg", allergens=[], city="Bengaluru"))
        session.commit()
        try:
            # First request adds a dish from some restaurant
            r1 = run_genie(db=session, user=user, message="Find spicy vegetarian food under ₹300.")
            assert r1["preview"] is not None
            assert r1["selected_dish"] is not None

            # View cart works cleanly
            vc = run_genie(db=session, user=user, message="show my cart")
            assert "view_cart" in vc["tool_calls"]
            assert r1["selected_dish"]["name"] in vc["reply"]

            # Sweet request either previews a dessert OR explains the restaurant conflict cleanly
            r2 = run_genie(db=session, user=user, message="I need to eat something sweet.")
            assert r2["status"] in ("awaiting_confirmation", "cart_conflict", "refused")
            if r2["status"] == "cart_conflict":
                assert "would you like to keep your current cart" in r2["reply"].lower()
                assert len(r2["alternatives"]) > 0
        finally:
            session.rollback()
            session.execute(delete(Order).where(Order.user_id == user.id))
            session.execute(delete(OrderConfirmation).where(OrderConfirmation.user_id == user.id))
            session.execute(delete(Cart).where(Cart.user_id == user.id))
            session.execute(delete(UserProfile).where(UserProfile.user_id == user.id))
            session.execute(delete(User).where(User.id == user.id))
            session.commit()
    engine.dispose()


def test_clear_cart_and_non_food_messages_do_not_add_default_dish():
    engine = create_engine(TEST_DB_URL)
    tag = uuid.uuid4().hex[:6]
    with Session(engine) as session:
        user = User(email=f"clear-{tag}@example.com")
        session.add(user)
        session.flush()
        session.add(UserProfile(user_id=user.id, diet="jain", allergens=[], city="Chennai"))
        session.commit()
        try:
            # Non-food / help / unrecognized messages must NOT add a dish to the cart
            h = run_genie(db=session, user=user, message="help", use_llm=False)
            assert h["preview"] is None
            assert h["status"] == "clarification_needed"

            u = run_genie(db=session, user=user, message="asdfgh", use_llm=False)
            assert u["preview"] is None
            assert u["status"] == "clarification_needed"

            # Add an item first
            r1 = run_genie(db=session, user=user, message="order something spicy", use_llm=False)
            assert r1["preview"] is not None

            # "clear" must clear the cart instead of adding another dish!
            c = run_genie(db=session, user=user, message="clear", use_llm=False)
            assert c["status"] == "cart_cleared"
            assert c["preview"] is None
            assert "cleared" in c["reply"].lower()
        finally:
            session.rollback()
            session.execute(delete(Order).where(Order.user_id == user.id))
            session.execute(delete(OrderConfirmation).where(OrderConfirmation.user_id == user.id))
            session.execute(delete(Cart).where(Cart.user_id == user.id))
            session.execute(delete(UserProfile).where(UserProfile.user_id == user.id))
            session.execute(delete(User).where(User.id == user.id))
            session.commit()
    engine.dispose()

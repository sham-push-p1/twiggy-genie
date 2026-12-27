"""50 additional chat journeys, separate from the 40 supplied rows.

Use the seeded PostgreSQL test DB. Each journey has an isolated account and
outer rollback, including for tools that commit their own transaction.
"""
import uuid

import pytest
from sqlalchemy.orm import Session

from app.agent.graph import run_genie
from app.db.models import User, UserProfile
from app.db.session import _session_factory
from app.services.cart import get_cart


@pytest.fixture
def journey(monkeypatch):
    monkeypatch.setenv("ENFORCE_HOURS", "false")
    with _session_factory()() as factory_session, factory_session.get_bind().connect() as connection:
        outer = connection.begin()
        try:
            with Session(connection, join_transaction_mode="create_savepoint") as db:
                user = User(email=f"{uuid.uuid4().hex}@example.com")
                db.add(user)
                db.flush()
                db.add(UserProfile(user_id=user.id, diet="jain", city="Chennai", allergens=[], budget_paise=100000))
                db.commit()

                def say(text, **params):
                    reply = run_genie(db=db, user=user, message=text, use_llm=False,
                                      include_safety_trace=False, **params)
                    assert not reply.get("order")
                    return reply

                yield say, lambda: get_cart(db, user.id)
        finally:
            outer.rollback()


@pytest.mark.parametrize("text", [
    "Read my basket", "show me my bag", "my shopping cart", "current basket",
    "my bag total", "view the order summary", "please list my basket",
    "what items are there in my cart now?", "cart contents", "Open my bag please",
])
def test_cart_language(journey, text):
    say, cart = journey
    added = say("order one idli sambar")
    assert added["preview"]
    before = cart()
    result = say(text)
    assert result["tool_calls"] == ["view_cart"]
    assert before["items"][0]["name"] in result["reply"] and before == cart()


@pytest.mark.parametrize("text", [
    "nothing for now", "never mind", "hold on", "don't buy a masala dosa",
    "do not add upma", "please don't order sprouts chaat", "never clear my cart",
    "not now", "yes but change my dish", "wait!",
])
def test_no_accidental_checkout(journey, text):
    say, cart = journey
    token = say("order idli sambar")["preview"]["confirmation_token"]
    before = cart()
    result = say(text, pending_confirmation_token=token)
    assert result["clarifying_question"] and not result["tool_calls"]
    assert cart() == before


@pytest.mark.parametrize(("text", "keyword"), [
    ("show me idly", "idli"), ("can I see the khichadi", "khichdi"),
    ("recommend kichdi", "khichdi"), ("show me sprout chat", "sprouts chaat"),
    ("looking for idlis", "idli"), ("I feel like millet khicdi", "khichdi"),
    ("any ideas for medu vadas?", "medu vada"), ("what dishes have lemon rice?", "lemon rice"),
    ("how about some khichri?", "khichdi"), ("let me see the rava upma", "rava upma"),
])
def test_suggestions(journey, text, keyword):
    say, cart = journey
    result = say(text)
    assert result["status"] == "suggestions" and result["alternatives"]
    assert all(keyword in d["name"].lower() and d["jain_friendly"] for d in result["alternatives"])
    assert not cart()["items"]


@pytest.mark.parametrize(("text", "index"), [
    ("first one", 0), ("second one", 1), ("third one please", 2), ("number 2", 1),
    ("pick the 1st", 0), ("I'll have the second", 1), ("take option 3", 2),
    ("add the second one to my cart", 1), ("get me the third dish", 2), ("let's try the first", 0),
])
def test_reference(journey, text, index):
    say, cart = journey
    options = say("show me Jain food")["alternatives"]
    assert len(options) == 3
    answer = say(text, suggested_ids=[d["id"] for d in options])
    assert answer["needs_confirmation"] and answer["preview"]
    assert cart()["items"][0]["dish_id"] == options[index]["id"]


@pytest.mark.parametrize(("text", "metric"), [
    ("cheapest one", "price_paise"), ("which one is fastest?", "eta_minutes"),
    ("quickest delivery", "eta_minutes"), ("best rated", "rating"),
    ("which is the cheapest option?", "price_paise"),
])
def test_compare(journey, text, metric):
    say, cart = journey
    options = say("show me Jain food")["alternatives"]
    result = say(text, suggested_ids=[d["id"] for d in options])
    assert result["status"] == "suggestions"
    best = max if metric == "rating" else min
    assert result["alternatives"][0][metric] == best(d[metric] for d in options)
    assert not cart()["items"]


@pytest.mark.parametrize("text", [
    "order chicken biryani please", "add a fish fry", "order dosa under 20",
    "order idli sambar in 1 minute", "order sprouts chaat within 2 minutes",
])
def test_unavailable_requests(journey, text):
    say, cart = journey
    result = say(text)
    assert result["refused"] and not result.get("preview")
    assert not cart()["items"]

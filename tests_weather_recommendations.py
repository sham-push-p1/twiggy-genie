"""Tests for weather & time-of-day contextual recommendations (bonus feature)."""
import json
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.db.session import _session_factory
from app.main import app
from app.services.recommendations import get_contextual_suggestions

IST = timezone(timedelta(hours=5, minutes=30))


class _FakeResp:
    def __init__(self, status_code: int, payload: dict):
        self.status_code = status_code
        self._payload = payload

    def json(self) -> dict:
        return self._payload


def test_rain_weather_prefers_warm_and_enforces_jain_and_allergens():
    fake_rain = _FakeResp(
        200,
        {"current": {"temperature_2m": 22.0, "weather_code": 63, "precipitation": 3.4}},
    )
    with patch("app.services.recommendations.httpx.get", return_value=fake_rain):
        with _session_factory()() as db:
            res = get_contextual_suggestions(
                db,
                city="Mumbai",
                diet="jain",
                allergens=["peanut", "tree_nut"],
                limit=4,
                now=datetime(2026, 12, 27, 20, 0, tzinfo=IST),
            )
    assert res["weather_available"] is True
    assert res["weather"]["condition"] == "rain"
    assert len(res["dishes"]) > 0
    for d in res["dishes"]:
        assert d["veg_type"] == "veg"
        assert d["jain_friendly"] is True
        assert d["allergens_known"] is True
        assert "peanut" not in d["allergens"]
        assert "tree_nut" not in d["allergens"]
        assert "description" not in json.dumps(d).lower()


def test_hot_weather_prefers_light_and_enforces_veg():
    fake_hot = _FakeResp(
        200,
        {"current": {"temperature_2m": 36.5, "weather_code": 0, "precipitation": 0.0}},
    )
    with patch("app.services.recommendations.httpx.get", return_value=fake_hot):
        with _session_factory()() as db:
            res = get_contextual_suggestions(
                db,
                city="Chennai",
                diet="veg",
                allergens=["dairy"],
                limit=4,
                now=datetime(2026, 12, 27, 13, 0, tzinfo=IST),
            )
    assert res["weather_available"] is True
    assert res["weather"]["condition"] == "hot"
    assert res["time_of_day"]["period"] == "lunch"
    assert len(res["dishes"]) > 0
    for d in res["dishes"]:
        assert d["veg_type"] == "veg"
        assert "dairy" not in d["allergens"]


def test_weather_failure_never_guesses_weather():
    with patch("app.services.recommendations.httpx.get", side_effect=RuntimeError("network down")):
        with _session_factory()() as db:
            res = get_contextual_suggestions(
                db,
                city="Bengaluru",
                diet="veg",
                allergens=["peanut"],
                limit=4,
                now=datetime(2026, 12, 27, 9, 0, tzinfo=IST),
            )
    assert res["weather_available"] is False
    assert res["weather"] is None
    assert "unavailable" in res["reason"].lower()
    assert res["time_of_day"]["period"] == "breakfast"
    assert len(res["dishes"]) > 0


def test_chennai_jain_dinner_uses_four_different_menu_photos():
    with patch("app.services.recommendations.fetch_city_weather", return_value=None):
        with _session_factory()() as db:
            result = get_contextual_suggestions(
                db, city="Chennai", diet="jain", max_price_paise=50000, limit=4,
                now=datetime(2026, 12, 27, 20, 0, tzinfo=IST),
            )
    picks = result["dishes"]
    assert len(picks) == 4
    assert len({d["name"].split(" (")[0] for d in picks}) == 4
    assert all(d["jain_friendly"] and d["price_paise"] <= 50000 for d in picks)


def test_contextual_recommendations_endpoint():
    fake_ok = _FakeResp(
        200,
        {"current": {"temperature_2m": 25.0, "weather_code": 1, "precipitation": 0.0}},
    )
    client = TestClient(app)
    with patch("app.services.recommendations.httpx.get", return_value=fake_ok):
        r = client.get(
            "/api/recommendations/contextual",
            params={"city": "Bengaluru", "diet": "jain", "allergens": ["peanut"], "limit": 3},
        )
    assert r.status_code == 200
    body = r.json()
    assert body["city"] == "Bengaluru"
    assert body["weather_available"] is True
    assert len(body["dishes"]) <= 3
    for d in body["dishes"]:
        assert d["jain_friendly"] is True
        assert "peanut" not in d["allergens"]

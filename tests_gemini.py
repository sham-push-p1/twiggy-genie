"""Unit tests for optional server-side Gemini integration (no live API key required)."""
from app.agent.gemini import gemini_enabled, polish_reply_with_gemini


def test_gemini_disabled_by_default(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setenv("AI_PROVIDER", "local")
    assert gemini_enabled() is False
    assert polish_reply_with_gemini(
        user_message="hello",
        draft_reply="Hey!",
        detected_language="english",
        status="ok",
    ) is None


def test_gemini_requires_api_key(monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "")
    assert gemini_enabled() is False

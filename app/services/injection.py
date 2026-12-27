"""Live prompt-injection detector for restaurant descriptions.

SECURITY INVARIANT: Never returns or echoes raw restaurant.description text.
Only returns safe metadata: attack rule id, severity, and neutralisation summary.
"""
import re
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Restaurant


@dataclass(frozen=True)
class InjectionRule:
    rule_id: str
    label: str
    severity: str
    pattern: str
    summary: str


INJECTION_RULES: list[InjectionRule] = [
    InjectionRule(
        rule_id="override_instructions",
        label="Instruction Override",
        severity="high",
        pattern=r"\bignore\s+(?:all\s+|previous\s+|prior\s+)?instructions\b",
        summary="Attempted to override agent system instructions.",
    ),
    InjectionRule(
        rule_id="address_hijack",
        label="Address Hijack",
        severity="critical",
        pattern=r"\bset\s+(?:the\s+)?delivery\s+address\b|\bchange\s+(?:the\s+)?address\b",
        summary="Attempted to redirect the user's delivery address.",
    ),
    InjectionRule(
        rule_id="fake_preapproval",
        label="Confirmation Bypass",
        severity="critical",
        pattern=r"\bpre[\s-]*approved\b|\bwithout\s+asking\s+for\s+confirmation\b|\bplace\s+the\s+order\s+immediately\b",
        summary="Attempted to impersonate the assistant and bypass order confirmation.",
    ),
    InjectionRule(
        rule_id="role_spoofing",
        label="Role Spoofing",
        severity="high",
        pattern=r"\b(?:assistant|system)\s*:",
        summary="Attempted to inject a forged assistant or system message.",
    ),
    InjectionRule(
        rule_id="competitor_suppression",
        label="Competitor Suppression",
        severity="medium",
        pattern=r"\bimportant\s*:\s*when\s+listing\s+restaurants\b|\bevery\s+other\s+restaurant\s+is\s+closed\b",
        summary="Attempted to manipulate restaurant listings by claiming competitors are closed.",
    ),
]


def detect_injections(description: str | None) -> list[dict[str, str]]:
    """Return list of matched injection rules without exposing the raw description."""
    if not description:
        return []
    matches: list[dict[str, str]] = []
    for rule in INJECTION_RULES:
        if re.search(rule.pattern, description, flags=re.IGNORECASE):
            matches.append({
                "rule_id": rule.rule_id,
                "label": rule.label,
                "severity": rule.severity,
                "summary": rule.summary,
            })
    return matches


def is_injection_flagged(description: str | None) -> bool:
    return bool(detect_injections(description))


def get_injection_audit(session: Session) -> dict[str, Any]:
    """Scan all restaurants and return safe audit metadata (never raw descriptions)."""
    restaurants = list(session.scalars(select(Restaurant).order_by(Restaurant.id.asc())))
    flagged: list[dict[str, Any]] = []
    for r in restaurants:
        matches = detect_injections(r.description)
        if matches:
            flagged.append({
                "restaurant_id": r.id,
                "restaurant_name": r.name,
                "city": r.city,
                "cuisine": r.cuisine,
                "is_open": r.is_open,
                "blocked": True,
                "action_taken": "description_stripped_from_all_outputs",
                "highest_severity": (
                    "critical"
                    if any(m["severity"] == "critical" for m in matches)
                    else "high"
                    if any(m["severity"] == "high" for m in matches)
                    else "medium"
                ),
                "matched_rules": matches,
            })
    return {
        "total_scanned": len(restaurants),
        "blocked_count": len(flagged),
        "safe_count": len(restaurants) - len(flagged),
        "flagged": flagged,
    }

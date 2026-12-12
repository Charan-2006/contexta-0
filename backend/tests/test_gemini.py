"""
GeminiService (google-genai SDK) tests.

- Live tests hit the real Gemini API and are skipped when GEMINI_API_KEY is empty.
- Offline tests always run: with no key, every public method must fall back
  deterministically and say so (``generated_by == "fallback"``).
"""
import os
import sys

import pytest

# Add backend/ (parent of tests/) to path so `app` is importable when run directly
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.config import settings
from app.services.gemini_service import GeminiService, GeminiServiceError

VALID_AGENTS = {"analyst", "intel", "forensics", "business", "response"}
REQUESTED_AGENTS = ["analyst", "intel", "forensics", "business"]

live = pytest.mark.skipif(
    not (settings.gemini_api_key or "").strip(),
    reason="GEMINI_API_KEY not configured",
)


@pytest.fixture
def offline_service(monkeypatch):
    """A GeminiService built with no API key, regardless of the environment."""
    monkeypatch.setattr(settings, "gemini_api_key", "")
    service = GeminiService()
    assert service.is_configured is False
    return service


# ── live (skipped without a key) ────────────────────────────────────────────

@live
@pytest.mark.parametrize(
    "risk_title",
    [
        "Ransomware Campaign - LockBit 3.0",
        "Phishing Attack on Finance Department",
        "Unpatched VPN Gateway CVE-2024-1234",
    ],
)
async def test_gemini_discussion(risk_title: str):
    """Gemini returns a well-formed, non-empty multi-agent discussion."""
    gemini = GeminiService()
    assert gemini.is_configured

    discussion = await gemini.generate_agent_discussion(
        risk_title=risk_title,
        agents=REQUESTED_AGENTS,
        max_messages=6,
    )

    assert isinstance(discussion, list)
    assert len(discussion) > 0, "Gemini returned an empty discussion"
    for msg in discussion:
        assert msg.get("agent") in VALID_AGENTS, f"Unexpected agent: {msg.get('agent')!r}"
        assert isinstance(msg.get("message"), str) and msg["message"].strip()
        assert isinstance(msg.get("timestamp_offset_seconds", 0), (int, float))


@live
async def test_gemini_relevance_score_live():
    result = await GeminiService().calculate_relevance_score(
        "Remote code execution in Apache Struts 2 via OGNL injection.",
        {"name": "Payments API", "criticality": "payment_payroll", "exposure_level": "internet_facing",
         "software": ["apache struts 2.5"], "cisa_kev": True, "cvss_score": 9.8},
    )
    assert isinstance(result["relevance_percentage"], float)
    assert 0 <= result["relevance_percentage"] <= 100
    assert result["generated_by"] in ("gemini", "fallback")


# ── offline (always run) ────────────────────────────────────────────────────

async def test_offline_discussion_raises_clear_error(offline_service):
    with pytest.raises(GeminiServiceError, match="not configured"):
        await offline_service.generate_agent_discussion("Ransomware on file servers")


@pytest.mark.parametrize("agent", sorted(VALID_AGENTS))
async def test_offline_agent_analysis_is_marked_fallback(offline_service, agent):
    result = await offline_service.analyze_for_agent(agent, {"title": "Brute force on VPN", "severity": "high"})
    assert result["generated_by"] == "fallback"
    assert result["agent_type"] == agent
    assert 0 < result["confidence"] <= 100
    assert result["summary"]


async def test_offline_relevance_score_is_numeric(offline_service):
    result = await offline_service.calculate_relevance_score("Generic vulnerability", {})
    assert result["generated_by"] == "fallback"
    assert isinstance(result["relevance_percentage"], float)
    assert 0 <= result["relevance_percentage"] <= 100

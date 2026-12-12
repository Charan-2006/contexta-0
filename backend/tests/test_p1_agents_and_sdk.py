"""
Milestone P1-B: google-genai SDK migration, calculate_relevance_score(),
5-agent consensus, and incident_analyses persistence.

Runs against the isolated temporary SQLite DB from conftest.py (never
backend/contexta.db). Gemini is forced offline so the deterministic agent
fallbacks are exercised and no network call is made.
"""

import json
import os
import subprocess
import sys
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import NullPool

import app.database as database
import app.main as main_module
import app.models  # noqa: F401  (register all tables)
import app.services.gemini_service as gemini_module
from app.agents.orchestrator import AgentOrchestrator
from app.config import settings
from app.models.incident import Incident, IncidentAnalysis, IncidentSeverity
from app.models.ledger import LedgerBlock
from app.services.gemini_service import GeminiService
from tests.auth_helpers import auth_headers_for, create_user

ASYNC_URL = os.environ["DATABASE_URL"]
SYNC_URL = os.environ["DATABASE_SYNC_URL"]
BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ALL_AGENTS = {"analyst", "intel", "forensics", "business", "response"}


# ── 1. SDK migration: no deprecated SDK, no warnings ────────────────────────

def test_import_emits_no_deprecation_warnings():
    """A fresh interpreter importing the service prints no FutureWarning/DeprecationWarning."""
    code = (
        "import sys, warnings\n"
        "warnings.simplefilter('always')\n"
        "with warnings.catch_warnings(record=True) as caught:\n"
        "    warnings.simplefilter('always')\n"
        "    import app.services.gemini_service\n"
        "bad = [f'{w.category.__name__}: {w.message}' for w in caught\n"
        "       if issubclass(w.category, (FutureWarning, DeprecationWarning))\n"
        "       and 'google' in (str(w.message) + str(w.filename)).lower()]\n"
        "print('BAD=' + repr(bad))\n"
        "print('GENERATIVEAI=' + str('google.generativeai' in sys.modules))\n"
        "print('API_CORE=' + str('google.api_core' in sys.modules))\n"
    )
    proc = subprocess.run(
        [sys.executable, "-W", "always", "-c", code],
        cwd=BACKEND_DIR, env=dict(os.environ), capture_output=True, text=True, timeout=120,
    )
    assert proc.returncode == 0, proc.stderr
    assert "BAD=[]" in proc.stdout, proc.stdout
    assert "GENERATIVEAI=False" in proc.stdout
    assert "FutureWarning" not in proc.stderr, proc.stderr
    assert "google.generativeai" not in proc.stderr


def test_service_source_uses_google_genai_only():
    source = open(gemini_module.__file__, encoding="utf-8").read()
    assert "google.generativeai" not in source
    assert "from google import genai" in source


# ── 2. calculate_relevance_score() never returns None ───────────────────────

@pytest.fixture
def offline(monkeypatch):
    monkeypatch.setattr(settings, "gemini_api_key", "")
    service = GeminiService()
    assert not service.is_configured
    return service


HIGH_RISK = {"criticality": "payment_payroll", "exposure_level": "internet_facing", "cisa_kev": True,
             "cvss_score": 9.8, "software": ["apache struts"]}
LOW_RISK = {"criticality": "dev_test", "exposure_level": "isolated", "cvss_score": 3.1, "software": ["nginx"]}
CVE_TEXT = "Remote code execution in Apache Struts via OGNL expression injection."


async def test_relevance_offline_is_numeric_bounded_and_deterministic(offline):
    for asset in (HIGH_RISK, LOW_RISK, {}, {"criticality": None, "cvss_score": "n/a"}):
        result = await offline.calculate_relevance_score(CVE_TEXT, asset)
        assert result is not None
        score = result["relevance_percentage"]
        assert isinstance(score, float) and 0.0 <= score <= 100.0
        assert result["generated_by"] == "fallback"
        assert result["recommended_priority"] in {"CRITICAL", "HIGH", "MEDIUM", "LOW"}

    high = await offline.calculate_relevance_score(CVE_TEXT, HIGH_RISK)
    low = await offline.calculate_relevance_score(CVE_TEXT, LOW_RISK)
    assert high["relevance_percentage"] > 80 > 40 > low["relevance_percentage"]
    assert (await offline.calculate_relevance_score(CVE_TEXT, HIGH_RISK)) == high  # deterministic
    assert any("Known Exploited Vulnerabilities" in f for f in high["risk_factors"])


async def test_relevance_kev_and_exposure_raise_score(offline):
    base = {"criticality": "core_backend", "exposure_level": "internal", "cvss_score": 7.5}
    plain = (await offline.calculate_relevance_score("x", base))["relevance_percentage"]
    kev = (await offline.calculate_relevance_score("x", {**base, "cisa_kev": True}))["relevance_percentage"]
    exposed = (await offline.calculate_relevance_score("x", {**base, "exposure_level": "internet_facing"}))["relevance_percentage"]
    assert kev > plain and exposed > plain


def _live_stub(monkeypatch, reply):
    service = GeminiService()
    service._api_key, service._client = "test-key", object()  # pretend configured

    async def fake_generate(prompt):
        if isinstance(reply, Exception):
            raise reply
        return reply

    monkeypatch.setattr(service, "_generate_content", fake_generate)
    return service


@pytest.mark.parametrize("reply, expected, source", [
    ('```json\n{"relevance_percentage": "87%", "confidence": 90, "reasoning": "r", "recommended_priority": "HIGH"}\n```', 87.0, "gemini"),
    ('{"relevance_percentage": 150}', 100.0, "gemini"),
    ('{"relevance_percentage": 0.42}', 42.0, "gemini"),
    ('{"relevance_percentage": null}', None, "fallback"),
    ("not json at all", None, "fallback"),
    (RuntimeError("quota exceeded"), None, "fallback"),
])
async def test_relevance_live_path_validates_gemini_output(monkeypatch, reply, expected, source):
    service = _live_stub(monkeypatch, reply)
    result = await service.calculate_relevance_score(CVE_TEXT, HIGH_RISK)
    assert result["generated_by"] == source
    assert isinstance(result["relevance_percentage"], float)
    assert 0.0 <= result["relevance_percentage"] <= 100.0
    if expected is not None:
        assert result["relevance_percentage"] == expected


# ── 3. Consensus key handling (unit) ────────────────────────────────────────

def test_consensus_accepts_canonical_and_legacy_agent_shapes():
    orch = AgentOrchestrator()
    canonical = {"status": "success", "confidence": 0.9, "summary": "s",
                 "analysis": {"key_findings": ["f1"], "recommendations": ["r1"], "summary": "s"},
                 "recommendations": ["r1"]}
    legacy = {"analysis_result": {"key_findings": ["f2"], "summary": "t"}, "confidence_score": 80}
    failed = {"status": "error", "confidence": 0, "analysis": {"error": True}}
    consensus = orch._generate_consensus(
        {"analyst": canonical, "intel": legacy, "forensics": failed},
        {"severity": "high"}, total_agents=3,
    )
    assert consensus["agents_reporting"] == 2 and consensus["total_agents"] == 3
    assert consensus["confidence_score"] == pytest.approx(0.85)
    assert {f["finding"] for f in consensus["key_findings"]} == {"f1", "f2"}
    assert consensus["agent_agreement"]["level"] == "low"


# ── 4. API: analyze -> consensus -> persisted -> retrievable ────────────────

@pytest.fixture(scope="module")
def sync_engine():
    assert "contexta.db" not in ASYNC_URL and "contexta.db" not in SYNC_URL
    engine = create_engine(SYNC_URL)
    database.Base.metadata.create_all(engine)
    yield engine
    engine.dispose()


@pytest.fixture(scope="module")
def client(sync_engine):
    mp = pytest.MonkeyPatch()
    async_engine = create_async_engine(ASYNC_URL, poolclass=NullPool)
    mp.setattr(database, "async_engine", async_engine)
    mp.setattr(database, "AsyncSessionLocal", async_sessionmaker(
        async_engine, class_=AsyncSession, expire_on_commit=False, autoflush=False))
    # Force offline Gemini for the shared singleton the agents use.
    mp.setattr(gemini_module.gemini_service, "_api_key", "")
    mp.setattr(gemini_module.gemini_service, "_client", None)
    mp.setattr(settings, "gemini_api_key", "")
    try:
        yield TestClient(main_module.app)
    finally:
        mp.undo()


@pytest.fixture
def analyst_headers(sync_engine):
    return auth_headers_for(create_user("analyst"))


@pytest.fixture
def incident_id(sync_engine):
    with Session(sync_engine, expire_on_commit=False) as s:
        inc = Incident(title="Ransomware encrypting finance file shares",
                       description="LockBit-style encryption on FS-01", severity=IncidentSeverity.CRITICAL,
                       iocs={"ips": ["203.0.113.9"]}, affected_assets=[])
        s.add(inc)
        s.commit()
        return str(inc.id)


def test_analyze_incident_runs_five_agents_and_builds_consensus(client, analyst_headers, incident_id, sync_engine):
    resp = client.post(f"/api/agents/analyze/{incident_id}", headers=analyst_headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()

    consensus = body["consensus_report"]
    assert consensus["agents_reporting"] == 5
    assert consensus["total_agents"] == 5
    assert consensus["agent_agreement"]["agents_reporting"] == 5
    assert consensus["agent_agreement"]["level"] == "high"
    assert 0 < consensus["confidence_score"] <= 1
    assert consensus["confidence_percent"] == pytest.approx(consensus["confidence_score"] * 100, abs=0.1)
    assert len(consensus["key_findings"]) >= 5
    assert {f["source"] for f in consensus["key_findings"]} == ALL_AGENTS
    assert consensus["prioritized_recommendations"]
    assert consensus["prioritized_recommendations"][0]["source"] == "response"
    assert consensus["immediate_actions"] and all(isinstance(a, str) for a in consensus["immediate_actions"])
    assert consensus["consensus_severity"] == "critical"  # incident severity is respected

    assert set(body["agent_results"]) == ALL_AGENTS
    for agent in body["agent_results"].values():
        assert agent["status"] == "success"
        assert 0 < agent["confidence"] <= 1
        assert agent["generated_by"] == "fallback"
    assert body["generated_by"] == "fallback"
    assert [a["agent_type"] for a in body["analyses"]] == ["analyst", "intel", "forensics", "business", "response"]
    assert body["persisted"] is True and body["analysis_run_id"]

    # Persisted: 5 agent rows + 1 consensus row, linked by run_id
    with Session(sync_engine) as s:
        rows = s.scalars(select(IncidentAnalysis).where(
            IncidentAnalysis.incident_id == uuid.UUID(incident_id))).all()
        ledger = s.scalars(select(LedgerBlock).where(
            LedgerBlock.action_type == "analysis_complete", LedgerBlock.resource_id == incident_id)).all()
    assert sorted(r.agent_type for r in rows) == sorted(ALL_AGENTS | {"consensus"})
    assert {r.analysis_result["run_id"] for r in rows} == {body["analysis_run_id"]}
    consensus_row = next(r for r in rows if r.agent_type == "consensus")
    assert json.loads(consensus_row.consensus_report)["agents_reporting"] == 5
    assert all(0 < r.confidence_score <= 100 for r in rows)
    assert len(ledger) == 1 and json.loads(ledger[0].data)["data"]["analysis_run_id"] == body["analysis_run_id"]


def test_get_analyses_returns_persisted_runs_newest_first(client, analyst_headers, incident_id):
    first = client.post(f"/api/agents/analyze/{incident_id}", headers=analyst_headers).json()
    second = client.post(f"/api/agents/analyze/{incident_id}", headers=analyst_headers).json()

    resp = client.get(f"/api/agents/analyses/{incident_id}", headers=analyst_headers)
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["total_runs"] == 2
    assert data["total_records"] == 12
    assert [r["run_id"] for r in data["runs"]] == [second["analysis_run_id"], first["analysis_run_id"]]

    latest = data["latest"]
    assert latest["run_id"] == second["analysis_run_id"]
    assert set(latest["agent_results"]) == ALL_AGENTS
    assert latest["consensus_report"]["agents_reporting"] == 5
    assert latest["consensus_report"]["key_findings"]
    assert latest["generated_by"] == "fallback"
    for agent in latest["agent_results"].values():
        assert agent["summary"] and 0 < agent["confidence"] <= 1

    created = [r["created_at"] for r in data["records"]]
    assert created == sorted(created, reverse=True)

    limited = client.get(f"/api/agents/analyses/{incident_id}", headers=analyst_headers, params={"limit": 1}).json()
    assert limited["total_runs"] == 1 and limited["runs"][0]["run_id"] == second["analysis_run_id"]


def test_get_analyses_empty_and_not_found(client, analyst_headers, incident_id):
    empty = client.get(f"/api/agents/analyses/{incident_id}", headers=analyst_headers).json()
    assert empty["total_runs"] == 0 and empty["latest"] is None and empty["records"] == []

    assert client.get(f"/api/agents/analyses/{uuid.uuid4()}", headers=analyst_headers).status_code == 404
    assert client.get(f"/api/agents/analyses/{incident_id}").status_code == 401


def test_targeted_analysis_has_consensus_over_requested_agents(client, analyst_headers, incident_id):
    resp = client.post(f"/api/agents/analyze/{incident_id}", headers=analyst_headers,
                       params=[("agents", "analyst"), ("agents", "intel")])
    assert resp.status_code == 200, resp.text
    consensus = resp.json()["consensus_report"]
    assert consensus["agents_reporting"] == 2 and consensus["total_agents"] == 2
    assert resp.json()["agents_used"] == ["analyst", "intel"]


def test_analyze_unknown_incident_404(client, analyst_headers):
    assert client.post(f"/api/agents/analyze/{uuid.uuid4()}", headers=analyst_headers).status_code == 404

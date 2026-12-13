"""
Production-hardening pass: agent telemetry from incident_analyses, calculated BWVS
on risks/incidents, newest-first ledger reads, config parsing, demo-log switch.

Runs against the isolated temporary SQLite DB from conftest.py.
"""

import os
import uuid
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

import app.main as main_module
import app.workers.scheduler as scheduler
from app.config import Settings
from app.models.asset import Asset, AssetCriticality, AssetType
from app.models.incident import Incident, IncidentAnalysis, IncidentSeverity
from app.models.playbook import Playbook
from app.models.risk import Risk, RiskScore
from tests.auth_helpers import make_auth_headers

AGENTS = {"analyst", "intel", "forensics", "business", "response"}


@pytest.fixture(scope="module")
def client():
    with TestClient(main_module.app) as c:
        yield c


@pytest.fixture(scope="module")
def headers(client):
    return make_auth_headers("analyst")


@pytest.fixture
def session(client):
    engine = create_engine(os.environ["DATABASE_SYNC_URL"])
    with Session(engine, expire_on_commit=False) as s:
        yield s
    engine.dispose()


def _status(client, headers):
    res = client.get("/api/agents/status", headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


def test_agent_status_requires_auth(client):
    assert client.get("/api/agents/status").status_code == 401


def test_agent_status_is_measured_from_incident_analyses(client, headers, session):
    body = _status(client, headers)
    assert set(body["agents"]) == AGENTS
    assert body["telemetry_source"] == "incident_analyses"
    assert all(a["status"] == "active" for a in body["agents"].values())  # legacy field kept
    before = body["agents"]["intel"]["telemetry"]["runs_total"]
    runs_before = body["summary"]["runs_total"]

    incident = Incident(title="Telemetry probe", severity=IncidentSeverity.HIGH)
    session.add(incident)
    session.flush()
    future = datetime.utcnow() + timedelta(minutes=5)  # newest rows in the table
    run_id = str(uuid.uuid4())
    session.add_all([
        IncidentAnalysis(incident_id=incident.id, agent_type="intel", confidence_score=80.0, created_at=future,
                         analysis_result={"run_id": run_id, "status": "success", "generated_by": "gemini",
                                          "summary": "older ok"}),
        IncidentAnalysis(incident_id=incident.id, agent_type="intel", confidence_score=0.0,
                         created_at=future + timedelta(seconds=1),
                         analysis_result={"run_id": run_id, "status": "error", "generated_by": "fallback",
                                          "summary": "newest failed"}),
        IncidentAnalysis(incident_id=incident.id, agent_type="consensus", confidence_score=75.0,
                         created_at=future + timedelta(seconds=2),
                         analysis_result={"run_id": run_id, "agents_used": ["intel"],
                                          "analysis_duration_seconds": 1.5}),
    ])
    session.commit()

    body = _status(client, headers)
    intel = body["agents"]["intel"]["telemetry"]
    assert intel["runs_total"] == before + 2
    assert intel["state"] == "error"
    assert intel["last_summary"] == "newest failed"
    assert intel["last_incident_title"] == "Telemetry probe"
    assert intel["failed_runs"] >= 1 and intel["success_rate"] < 1.0
    assert intel["llm_runs"] >= 1 and intel["fallback_runs"] >= 1
    assert body["summary"]["runs_total"] == runs_before + 1
    assert body["summary"]["avg_duration_seconds"] is not None
    assert body["recent_activity"][0]["agent_type"] == "consensus"
    assert body["recent_activity"][1]["summary"] == "newest failed"


def test_agent_that_never_ran_is_idle_with_null_rates(client, headers, session):
    session.query(IncidentAnalysis).filter(IncidentAnalysis.agent_type == "business").delete()
    session.commit()
    t = _status(client, headers)["agents"]["business"]["telemetry"]
    assert t["state"] == "idle" and t["runs_total"] == 0
    assert t["success_rate"] is None and t["avg_confidence_percent"] is None and t["last_run_at"] is None


def test_risk_and_incident_expose_latest_calculated_bwvs(client, headers, session):
    risk = Risk(title="BWVS probe", bwvs_score=84.0, priority_score=84.0)
    session.add(risk)
    session.flush()
    old = dict(cvss_score=1, exploit_activity=1, exposure_level=1, asset_criticality=1,
               business_impact=1, ai_relevance=1, final_bwvs=10)
    new = dict(cvss_score=9, exploit_activity=10, exposure_level=8, asset_criticality=9,
               business_impact=6, ai_relevance=7, final_bwvs=84.0)
    now = datetime.utcnow()
    session.add_all([
        RiskScore(risk_id=risk.id, calculation_timestamp=now - timedelta(days=1), **old),
        RiskScore(risk_id=risk.id, calculation_timestamp=now, **new),
    ])
    linked = Incident(title="linked", risk_id=risk.id, severity=IncidentSeverity.LOW)
    unlinked = Incident(title="unlinked", severity=IncidentSeverity.CRITICAL)
    session.add_all([linked, unlinked])
    session.commit()

    detail = client.get(f"/api/risks/{risk.id}", headers=headers).json()
    assert detail["bwvs_components"] == {k: float(v) for k, v in new.items()}

    by_id = {i["id"]: i for i in client.get("/api/incidents/?page_size=100", headers=headers).json()}
    got = by_id[str(linked.id)]["linked_risk"]
    assert got["bwvs_score"] == 84.0
    assert got["bwvs_components"]["exploit_activity"] == 10.0
    # Severity must never be turned into a made-up score.
    assert by_id[str(unlinked.id)]["linked_risk"] is None


def test_incident_timeline_events_are_persisted(client, headers):
    created = client.post("/api/incidents/", headers=headers, json={"title": "timeline", "severity": "low"}).json()
    res = client.post(f"/api/incidents/{created['id']}/close", headers=headers, json={"resolution": "done"})
    assert res.status_code == 200, res.text
    events = [e["event"] for e in client.get(f"/api/incidents/{created['id']}/timeline", headers=headers).json()]
    assert events == ["Incident created", "Incident closed"]


def test_ledger_blocks_newest_first(client, headers):
    client.post("/api/incidents/", headers=headers, json={"title": "ledger order", "severity": "low"})
    asc = client.get("/api/ledger/blocks?limit=2", headers=headers).json()["blocks"]
    desc = client.get("/api/ledger/blocks?limit=2&order=desc", headers=headers).json()
    assert asc[0]["index"] == 0  # default contract unchanged
    assert desc["blocks"][0]["index"] == desc["total"] - 1
    assert desc["blocks"][0]["previous_hash"] == desc["blocks"][1]["hash"]
    assert client.get("/api/ledger/blocks?order=sideways", headers=headers).status_code == 422


@pytest.mark.parametrize("raw, expected", [
    ('["https://soc.example.com"]', ["https://soc.example.com"]),
    ("https://a.example.com, https://b.example.com", ["https://a.example.com", "https://b.example.com"]),
    ("[https://a.example.com]", ["https://a.example.com"]),
    ("", []),
    ("{}", []),
])
def test_cors_origins_never_fall_back_to_localhost(raw, expected):
    assert Settings(cors_origins=raw).cors_origins_list == expected


def test_placeholder_api_keys_count_as_unconfigured():
    s = Settings(gemini_api_key="your-gemini-api-key-here", nvd_api_key="your-nvd-api-key-optional")
    assert not s.gemini_api_key and not s.nvd_api_key
    assert Settings(gemini_api_key="AIza-real-looking").gemini_api_key == "AIza-real-looking"


async def test_fake_log_switch_is_honoured(monkeypatch):
    import app.database as database

    def boom(*a, **k):
        raise AssertionError("log generation ran although FAKE_LOG_ENABLED=false")

    monkeypatch.setattr(scheduler.settings, "app_env", "development")
    monkeypatch.setattr(scheduler.settings, "fake_log_enabled", False)
    monkeypatch.setattr(database, "AsyncSessionLocal", boom)
    await scheduler.generate_logs_job()


@pytest.mark.parametrize("action, field", [("isolate_host", "hostname"), ("isolate_host", "id"), ("block_ip", "ip_address")])
def test_explicit_tier0_target_needs_admin_without_a_linked_incident(client, headers, session, action, field):
    """Typing a Tier-0 host/IP on a playbook card must not downgrade approval to analyst."""
    suffix = uuid.uuid4().hex[:8]
    asset = Asset(name=f"Payroll {suffix}", hostname=f"payroll-{suffix}.corp",
                  ip_address=f"10.9.{int(suffix[:2], 16)}.{int(suffix[2:4], 16)}",
                  asset_type=AssetType.SERVER, criticality=AssetCriticality.PAYMENT_PAYROLL)
    playbook = Playbook(name=f"contain {suffix}", category="test", is_active=True,
                        steps=[{"order": 1, "name": "contain", "action": action, "parameters": {}}])
    session.add_all([asset, playbook])
    session.commit()

    target = str(getattr(asset, field)).upper()
    res = client.post(f"/api/playbooks/{playbook.id}/execute", headers=headers, json={"parameters": {"target": target}})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["status"] == "pending_approval"
    assert body["dry_run_preview"]["approval_policy"]["required_role"] == "admin"
    assert body["dry_run_preview"]["target_asset"]["name"] == asset.name

    other_analyst = make_auth_headers("analyst")
    assert client.post(f"/api/playbooks/executions/{body['id']}/approve", headers=other_analyst).status_code == 403


# -- fresh production deployments ---------------------------------------------


@pytest.fixture
async def empty_db():
    """A brand-new, separate in-memory database (the shared test DB is already seeded)."""
    from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
    from sqlalchemy.pool import StaticPool

    from app.models.base import Base
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)() as db:
        yield db
    await engine.dispose()


async def _count(db, model):
    from sqlalchemy import func, select

    return await db.scalar(select(func.count()).select_from(model))


async def test_seed_demo_data_off_installs_only_playbooks(empty_db, monkeypatch):
    from app.config import get_settings
    from app.models.user import User
    from app.services.seeder import run_startup_seed

    monkeypatch.setattr(get_settings(), "seed_demo_data", False)
    for _ in range(2):  # every restart runs this; it must not duplicate playbooks
        assert await run_startup_seed(empty_db) is None
        assert await _count(empty_db, Playbook) == 4
    for model in (Asset, Risk, Incident, User):
        assert await _count(empty_db, model) == 0


async def test_demo_users_refused_in_production(empty_db, monkeypatch):
    from app.config import get_settings
    from app.models.user import User
    from app.services.seeder import DatabaseSeeder

    monkeypatch.setattr(get_settings(), "app_env", "production")
    with pytest.raises(RuntimeError):
        await DatabaseSeeder(empty_db).seed_users()
    assert await _count(empty_db, User) == 0


async def test_create_admin_script(empty_db):
    from sqlalchemy import select

    from app.auth.password import verify_password
    from app.models.ledger import LedgerBlock
    from app.models.user import User, UserRole
    from scripts.create_admin import create_admin

    with pytest.raises(ValueError):
        await create_admin(empty_db, "root@example.com", "root", "short")
    assert await create_admin(empty_db, "root@example.com", "root", "first-long-password") == "created"
    assert await create_admin(empty_db, "root@example.com", "root", "other-long-password") == "updated"
    with pytest.raises(ValueError):
        await create_admin(empty_db, "second@example.com", "root", "another-long-password")

    user = await empty_db.scalar(select(User))
    assert user.role == UserRole.ADMIN and user.is_active
    assert verify_password("other-long-password", user.hashed_password)
    blocks = (await empty_db.execute(select(LedgerBlock))).scalars().all()
    assert "password" not in str([b.data for b in blocks])


def test_anonymous_cve_collection_disabled_in_production(client, monkeypatch):
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "app_env", "production")
    assert client.post("/api/cves/public/collect").status_code == 403


# -- digital twin -------------------------------------------------------------


def test_simulation_finds_a_path_of_exactly_max_hops(client, headers, monkeypatch):
    """Ransomware reaches 3 hops: a target 3 hops away is hit, one 4 hops away is not."""
    from app.api.routes.twin import get_hydrated_twin
    from app.twin.engine import DigitalTwinEngine

    twin = DigitalTwinEngine()
    nodes = [f"n{i}" for i in range(5)]
    for node in nodes:
        twin.add_asset(node, "server", node, "medium")
    for a, b in zip(nodes, nodes[1:]):
        twin.add_connection(a, b)
    monkeypatch.setitem(main_module.app.dependency_overrides, get_hydrated_twin, lambda: twin)

    def run(target):
        res = client.post("/api/twin/simulate", headers=headers,
                          json={"attack_type": "ransomware", "entry_point": "n0", "target": target})
        assert res.status_code == 200, res.text
        return res.json()["paths_found"]

    found = run("n3")
    assert [p["path"] for p in found] == [["n0", "n1", "n2", "n3"]]
    assert "via 3 hops" in found[0]["description"]
    assert run("n4") == []


@pytest.mark.parametrize("path", [
    "stats", "export", "critical-paths", "blast-radius/x",
    "attack-paths/bfs?start_id=a&target_id=b", "attack-paths/dfs?start_id=a&target_id=b",
])
def test_network_map_needs_login_in_production(client, headers, monkeypatch, path):
    from app.config import get_settings

    url = f"/api/twin/{path}"
    in_development = client.get(url).status_code
    assert in_development != 401
    monkeypatch.setattr(get_settings(), "app_env", "production")
    assert client.get(url).status_code == 401
    assert client.get(url, headers=headers).status_code == in_development

"""
Milestone P0-A integration tests: security lockdown and crashing-route fixes.

Runs against the isolated temporary SQLite DB configured in conftest.py
(DATABASE_URL / DATABASE_SYNC_URL env vars) — never backend/contexta.db.
"""

import os
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import NullPool

import app.models  # noqa: F401  (register all tables on Base.metadata)
from app.api.routes import admin as admin_routes
from app.database import Base, get_db
from tests.auth_helpers import make_auth_headers
from app.main import app
from app.models.playbook import Playbook, PlaybookExecution, PlaybookStatus
from app.models.risk import Risk, RiskStatus

ASYNC_URL = os.environ["DATABASE_URL"]
SYNC_URL = os.environ["DATABASE_SYNC_URL"]


# ── Fixtures ────────────────────────────────────────────────────────────────

@pytest.fixture(scope="module")
def client():
    """TestClient wired to the isolated temp DB (lifespan/seeding/scheduler not started)."""
    assert "contexta.db" not in ASYNC_URL and "contexta.db" not in SYNC_URL, (
        "Refusing to run against the developer database"
    )

    sync_engine = create_engine(SYNC_URL)
    Base.metadata.drop_all(sync_engine)
    Base.metadata.create_all(sync_engine)

    # NullPool: a fresh aiosqlite connection per request, so nothing is shared
    # across the per-request event loops TestClient uses without lifespan.
    async_engine = create_async_engine(ASYNC_URL, poolclass=NullPool)
    session_factory = async_sessionmaker(async_engine, class_=AsyncSession, expire_on_commit=False)

    async def override_get_db():
        async with session_factory() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    app.dependency_overrides[get_db] = override_get_db
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.pop(get_db, None)
        sync_engine.dispose()


@pytest.fixture(scope="module")
def sync_session(client):
    engine = create_engine(SYNC_URL)
    with Session(engine) as session:
        yield session
    engine.dispose()


def _auth(role: str) -> dict:
    # Tokens must belong to a real, active user (P0-D active-user check).
    return make_auth_headers(role)


@pytest.fixture
def admin_headers(client):  # depends on client so tables exist first
    return _auth("admin")


@pytest.fixture
def analyst_headers(client):
    return _auth("analyst")


@pytest.fixture
def no_network_seeder(monkeypatch):
    """Stub the seeder so /reseed never hits NVD/CISA during tests."""

    class _FakeSeeder:
        def __init__(self, db):
            pass

        async def needs_seeding(self):
            return False, {"assets": 0, "cves": 0, "risks": 0}

    monkeypatch.setattr(admin_routes, "DatabaseSeeder", _FakeSeeder)


# ── 401: unauthenticated access ─────────────────────────────────────────────

@pytest.mark.parametrize(
    "method,path,kwargs",
    [
        ("get", "/api/admin/stats", {}),
        ("post", "/api/admin/reseed", {"json": {}}),
        ("post", "/api/twin/simulate", {"params": {"attack_type": "ransomware", "entry_point": "web-01"}}),
        ("post", "/api/agents/analyze/demo", {}),
        ("post", "/api/ml/predict", {"json": {"flow_pkts_s": 10}}),
    ],
)
def test_unauthenticated_requests_return_401(client, method, path, kwargs):
    resp = getattr(client, method)(path, **kwargs)
    assert resp.status_code == 401, resp.text


@pytest.mark.parametrize(
    "method,path,kwargs",
    [
        ("post", "/api/twin/simulate", {"params": {"attack_type": "ransomware", "entry_point": "web-01"}}),
        ("post", "/api/agents/analyze/demo", {}),
        ("post", "/api/ml/predict", {"json": {"flow_pkts_s": 10}}),
    ],
)
def test_invalid_bearer_token_returns_401(client, method, path, kwargs):
    resp = getattr(client, method)(path, headers={"Authorization": "Bearer not-a-jwt"}, **kwargs)
    assert resp.status_code == 401, resp.text


# ── 403 / 200: admin RBAC ───────────────────────────────────────────────────

def test_analyst_forbidden_on_admin_stats(client, analyst_headers):
    assert client.get("/api/admin/stats", headers=analyst_headers).status_code == 403


def test_analyst_forbidden_on_admin_reseed(client, analyst_headers, no_network_seeder):
    resp = client.post("/api/admin/reseed", json={}, headers=analyst_headers)
    assert resp.status_code == 403


def test_admin_allowed_on_admin_stats(client, admin_headers):
    resp = client.get("/api/admin/stats", headers=admin_headers)
    assert resp.status_code == 200, resp.text
    assert "counts" in resp.json()


def test_admin_allowed_on_admin_reseed(client, admin_headers, no_network_seeder):
    resp = client.post("/api/admin/reseed", json={}, headers=admin_headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["success"] is True


def test_reseed_blocked_in_production(client, admin_headers, no_network_seeder, monkeypatch):
    monkeypatch.setattr(admin_routes.settings, "app_env", "Production")
    resp = client.post("/api/admin/reseed", json={}, headers=admin_headers)
    assert resp.status_code == 403


# ── PUT /api/risks/{id}/status ──────────────────────────────────────────────

@pytest.fixture
def risk_id(sync_session):
    risk = Risk(title="P0 test risk", status=RiskStatus.ACTIVE, bwvs_score=50.0)
    sync_session.add(risk)
    sync_session.commit()
    return str(risk.id)


def test_risk_status_valid_transition_returns_200(client, analyst_headers, risk_id, sync_session):
    resp = client.put(
        f"/api/risks/{risk_id}/status",
        params={"new_status": RiskStatus.INVESTIGATING.value, "notes": "triaging"},
        headers=analyst_headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "investigating"

    sync_session.expire_all()
    stored = sync_session.get(Risk, uuid.UUID(risk_id))
    assert stored.status == RiskStatus.INVESTIGATING
    assert stored.remediation_notes == "triaging"


def test_risk_status_invalid_value_returns_422(client, analyst_headers, risk_id):
    resp = client.put(
        f"/api/risks/{risk_id}/status",
        params={"new_status": "not-a-status"},
        headers=analyst_headers,
    )
    assert resp.status_code == 422, resp.text


def test_risk_status_unknown_risk_returns_404(client, analyst_headers):
    resp = client.put(
        f"/api/risks/{uuid.uuid4()}/status",
        params={"new_status": "resolved"},
        headers=analyst_headers,
    )
    assert resp.status_code == 404, resp.text


# ── POST /api/playbooks/executions/{id}/cancel ──────────────────────────────

@pytest.fixture
def running_execution_id(sync_session):
    playbook = Playbook(name=f"P0 test playbook {uuid.uuid4().hex[:8]}", steps=[])
    sync_session.add(playbook)
    sync_session.flush()
    execution = PlaybookExecution(playbook_id=playbook.id, status=PlaybookStatus.RUNNING)
    sync_session.add(execution)
    sync_session.commit()
    return str(execution.id)


def test_cancel_active_execution_returns_200(client, analyst_headers, running_execution_id, sync_session):
    resp = client.post(
        f"/api/playbooks/executions/{running_execution_id}/cancel", headers=analyst_headers
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["execution_id"] == running_execution_id

    sync_session.expire_all()
    stored = sync_session.get(PlaybookExecution, uuid.UUID(running_execution_id))
    assert stored.status == PlaybookStatus.CANCELLED
    assert stored.completed_at is not None


def test_cancel_nonexistent_execution_returns_404(client, analyst_headers):
    resp = client.post(f"/api/playbooks/executions/{uuid.uuid4()}/cancel", headers=analyst_headers)
    assert resp.status_code == 404, resp.text


def test_cancel_malformed_execution_id_returns_404(client, analyst_headers):
    resp = client.post("/api/playbooks/executions/not-a-uuid/cancel", headers=analyst_headers)
    assert resp.status_code == 404, resp.text

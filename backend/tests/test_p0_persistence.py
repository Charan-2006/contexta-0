"""
Milestone P0-C: persistent audit ledger & digital twin topology.

Each "restart" exits the TestClient context (runs lifespan shutdown), drops every
in-process singleton (twin engine, legacy RAM ledger) and enters a new TestClient
context (runs lifespan startup again), so only what is in the database survives —
the same as a process restart.

Runs against the isolated temporary SQLite DB configured in conftest.py, never
backend/contexta.db.
"""

import os
import uuid
from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import NullPool

import app.database as database
import app.ledger.chain as ledger_chain
import app.main as main_module
import app.models  # noqa: F401  (register all tables)
import app.services.seeder as seeder_module
import app.twin.engine as twin_engine_module
from app.api.routes import ledger as ledger_routes
from app.config import Settings
from tests.auth_helpers import make_auth_headers
from app.models.asset import Asset, AssetCriticality, AssetType, ExposureLevel
from app.models.ledger import LedgerBlock
from app.models.topology import TopologyEdge

ASYNC_URL = os.environ["DATABASE_URL"]
SYNC_URL = os.environ["DATABASE_SYNC_URL"]


# ── Fixtures ────────────────────────────────────────────────────────────────

@pytest.fixture(scope="module")
def sync_engine():
    assert "contexta.db" not in ASYNC_URL and "contexta.db" not in SYNC_URL, (
        "Refusing to run against the developer database"
    )
    engine = create_engine(SYNC_URL)
    database.Base.metadata.drop_all(engine)
    database.Base.metadata.create_all(engine)
    yield engine
    engine.dispose()


@pytest.fixture(scope="module")
def app_runner(sync_engine):
    """
    Yields ``restart()`` -> context manager running one full app lifetime.

    The app's own engine/session factory are swapped for a NullPool engine on the
    temp DB so no pooled aiosqlite connection outlives the event loop of the
    TestClient that opened it. Startup NVD seeding and the scheduler are stubbed.
    """
    mp = pytest.MonkeyPatch()
    async_engine = create_async_engine(ASYNC_URL, poolclass=NullPool)
    mp.setattr(database, "async_engine", async_engine)
    mp.setattr(
        database,
        "AsyncSessionLocal",
        async_sessionmaker(async_engine, class_=AsyncSession, expire_on_commit=False, autoflush=False),
    )

    async def _no_seed(db):
        return None

    mp.setattr(seeder_module, "run_startup_seed", _no_seed)
    mp.setattr(main_module, "setup_scheduler", lambda: None)
    mp.setattr(main_module, "shutdown_scheduler", lambda: None)

    @contextmanager
    def restart():
        # Drop all in-process state, as a new process would start with.
        mp.setattr(twin_engine_module, "_twin_engine", None)
        mp.setattr(ledger_chain, "_ledger", None)
        with TestClient(main_module.app) as client:  # runs lifespan startup/shutdown
            yield client

    try:
        yield restart
    finally:
        mp.undo()


def _auth(role: str = "admin") -> dict:
    # Tokens must belong to a real, active user (P0-D active-user check).
    return make_auth_headers(role)


@pytest.fixture(scope="module")
def admin(sync_engine):  # depends on sync_engine so tables exist first
    return _auth("admin")


@pytest.fixture(scope="module")
def analyst(sync_engine):
    return _auth("analyst")


def _all_blocks(client, headers):
    resp = client.get("/api/ledger/blocks", params={"limit": 100}, headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["total"] == len(body["blocks"])
    return body["blocks"]


# ── 1. Ledger survives restart & verifies ───────────────────────────────────

def test_ledger_blocks_survive_restart_and_verify(app_runner, admin, analyst):
    email = f"p0c_{uuid.uuid4().hex[:8]}@contexta.io"

    with app_runner() as client:
        # Auth flows write through LedgerService
        reg = client.post("/api/auth/register", json={
            "email": email, "username": email.split("@")[0],
            "password": "Password123!", "full_name": "P0C Analyst",
        })
        assert reg.status_code == 201, reg.text
        login = client.post("/api/auth/login", data={"username": email, "password": "Password123!"})
        assert login.status_code == 200, login.text

        # Incident mutation (IncidentService -> LedgerService)
        inc = client.post("/api/incidents/", headers=analyst, json={
            "title": "P0-C persistence incident", "description": "ledger restart test", "severity": "high",
        })
        assert inc.status_code == 201, inc.text
        incident_id = inc.json()["id"]

        # Direct ledger API write
        logged = client.post("/api/ledger/log", headers=analyst, params={
            "incident_id": incident_id, "actor": "ResponseAgent", "action": "host_isolated",
        })
        assert logged.status_code == 200, logged.text

        before = _all_blocks(client, admin)
        verify = client.get("/api/ledger/verify", headers=admin).json()
        assert verify["valid"] is True, verify

    event_types = [b["event_type"] for b in before]
    assert event_types[0] == "genesis"
    for expected in ("access_granted", "user_login", "incident_created", "action_taken"):
        assert expected in event_types, (expected, event_types)
    assert [b["index"] for b in before] == list(range(len(before)))  # contiguous, oldest first
    for prev, cur in zip(before, before[1:]):
        assert cur["previous_hash"] == prev["hash"]

    # ---- full restart ----
    with app_runner() as client:
        after = _all_blocks(client, admin)
        assert [(b["index"], b["hash"]) for b in after] == [(b["index"], b["hash"]) for b in before]

        verify = client.get("/api/ledger/verify", headers=admin)
        assert verify.status_code == 200
        assert verify.json()["valid"] is True
        assert verify.json()["blocks_verified"] == len(before)

        stats = client.get("/api/ledger/", headers=admin).json()
        assert stats["total_blocks"] == len(before)
        assert stats["chain_valid"] is True

        timeline = client.get(f"/api/ledger/timeline/{incident_id}", headers=admin).json()
        assert {"incident_created", "action_taken"} <= {b["event_type"] for b in timeline["timeline"]}

        # Appending after restart chains onto the persisted tip
        client.post("/api/ledger/log", headers=analyst, params={
            "incident_id": incident_id, "actor": "SOC_Analyst", "action": "post_restart_note",
        })
        latest = _all_blocks(client, admin)[-1]
        assert latest["index"] == len(before)
        assert latest["previous_hash"] == before[-1]["hash"]
        assert client.get("/api/ledger/verify", headers=admin).json()["valid"] is True


def test_genesis_block_is_deterministic(sync_engine):
    with Session(sync_engine) as s:
        genesis = s.scalars(select(LedgerBlock).where(LedgerBlock.block_number == 0)).one()
    assert genesis.block_hash == LedgerBlock.create_genesis_block().block_hash
    assert genesis.previous_hash == "0" * 64


def test_tampered_block_fails_verification(app_runner, admin, sync_engine):
    with Session(sync_engine) as s:
        block = s.scalars(select(LedgerBlock).where(LedgerBlock.block_number == 1)).one()
        original = block.data
        block.data = original.replace("system", "attacker", 1)
        s.commit()
    try:
        with app_runner() as client:
            result = client.get("/api/ledger/verify", headers=admin).json()
            assert result["valid"] is False
            assert 1 in result["invalid_blocks"]
    finally:
        with Session(sync_engine) as s:
            block = s.scalars(select(LedgerBlock).where(LedgerBlock.block_number == 1)).one()
            block.data = original
            s.commit()


async def test_append_retries_after_losing_race(app_runner, sync_engine):
    """A writer that read a stale tip collides on block_number, rolls back its SAVEPOINT and retries."""
    from app.services.ledger_service import LedgerService

    async with database.AsyncSessionLocal() as db:
        service = LedgerService(db)
        tip = await service.get_latest_block()
        stale = await service.get_block_by_number(tip.block_number - 1)

        real_latest = service.get_latest_block
        calls = {"n": 0}

        async def stale_once():
            calls["n"] += 1
            return stale if calls["n"] == 1 else await real_latest()

        service.get_latest_block = stale_once
        block = await service.append_block("race_test", actor="tester", data={"k": "v"})
        await db.commit()

        assert calls["n"] == 2  # first attempt collided, second succeeded
        assert block.block_number == tip.block_number + 1
        assert block.previous_hash == tip.block_hash

    async with database.AsyncSessionLocal() as db:
        assert (await LedgerService(db).verify_chain())["valid"] is True


# ── 2. Reset is forbidden in production ─────────────────────────────────────

def test_ledger_reset_forbidden_in_production(app_runner, admin, sync_engine, monkeypatch):
    with Session(sync_engine) as s:
        count_before = s.scalar(select(func.count(LedgerBlock.id)))

    monkeypatch.setattr(ledger_routes.settings, "app_env", "Production")
    # This test is about the reset route, not startup: skip the P0-D production
    # secret guardrail (covered in test_p0_hardening.py), which would otherwise
    # reject the dev .env secrets before the app starts.
    monkeypatch.setattr(Settings, "validate_production_secrets", lambda self: None)
    with app_runner() as client:
        resp = client.post("/api/ledger/reset", headers=admin)
        assert resp.status_code == 403, resp.text

    with Session(sync_engine) as s:
        assert s.scalar(select(func.count(LedgerBlock.id))) == count_before


def test_ledger_reset_requires_admin(app_runner, analyst):
    with app_runner() as client:
        assert client.post("/api/ledger/reset", headers=analyst).status_code == 403
        assert client.post("/api/ledger/reset").status_code == 401


# ── 3. Twin topology survives restart ───────────────────────────────────────

NODES = [
    ("p0c-web", "server", "P0C Web Frontend", "high", "dmz"),
    ("p0c-app", "application", "P0C App Tier", "high", "internal"),
    ("p0c-db", "database", "P0C Customer DB", "critical", "restricted"),
]


def test_twin_topology_survives_restart(app_runner, admin, sync_engine):
    with app_runner() as client:
        for node_id, asset_type, name, crit, zone in NODES:
            resp = client.post("/api/twin/assets", headers=admin, params={
                "asset_id": node_id, "asset_type": asset_type, "name": name,
                "criticality": crit, "zone": zone,
            })
            assert resp.status_code == 200, resp.text

        for src, dst, protos in [("p0c-web", "p0c-app", ["https"]), ("p0c-app", "p0c-db", ["sql", "tcp"])]:
            resp = client.post("/api/twin/connections", headers=admin, params={
                "source_id": src, "target_id": dst, "protocols": protos, "port": 443 if src == "p0c-web" else 5432,
            })
            assert resp.status_code == 200, resp.text

        missing = client.post("/api/twin/connections", headers=admin,
                              params={"source_id": "p0c-web", "target_id": "does-not-exist"})
        assert missing.status_code == 404

    with Session(sync_engine) as s:
        assert s.scalar(select(func.count(TopologyEdge.id))) == 2
        assert s.scalar(select(func.count(Asset.id))) >= 3

    # ---- full restart ----
    with app_runner() as client:
        export = client.get("/api/twin/export", headers=admin)
        assert export.status_code == 200, export.text
        data = export.json()
        assert data["source"] == "database"

        nodes = {n["id"]: n for n in data["nodes"]}
        for node_id, asset_type, name, crit, zone in NODES:
            assert node_id in nodes, f"{node_id} missing after restart"
            assert nodes[node_id]["name"] == name
            assert nodes[node_id]["type"] == asset_type
            assert nodes[node_id]["criticality"] == crit
            assert nodes[node_id]["zone"] == zone

        edges = {(e["source"], e["target"]): e for e in data["edges"]}
        assert edges[("p0c-web", "p0c-app")]["protocols"] == ["https"]
        assert edges[("p0c-app", "p0c-db")]["protocols"] == ["sql", "tcp"]
        assert edges[("p0c-app", "p0c-db")]["port"] == 5432

        sim = client.post("/api/twin/simulate", headers=admin, params={
            "attack_type": "ransomware", "entry_point": "p0c-web", "target": "p0c-db",
        })
        assert sim.status_code == 200, sim.text
        body = sim.json()
        assert body["entry_point"] == "p0c-web"
        assert ["p0c-web", "p0c-app", "p0c-db"] in [p["path"] for p in body["paths_found"]]

        attack = client.post("/api/twin/simulate-attack", headers=admin, json={"compromised_node": "p0c-web"})
        assert attack.status_code == 200, attack.text
        assert ["p0c-web", "p0c-app", "p0c-db"] in attack.json()["attack_paths"]


def test_default_edges_generated_for_persisted_assets(app_runner, admin, sync_engine):
    """Assets in DB but no topology_edges -> deterministic default edges are generated and saved."""
    with Session(sync_engine) as s:
        s.query(TopologyEdge).delete()
        s.query(Asset).delete()
        s.add_all([
            Asset(name="Edge Gateway", asset_type=AssetType.NETWORK_DEVICE,
                  exposure_level=ExposureLevel.INTERNET_FACING, criticality=AssetCriticality.CORE_BACKEND),
            Asset(name="Public API", asset_type=AssetType.SERVER,
                  exposure_level=ExposureLevel.INTERNET_FACING, criticality=AssetCriticality.CORE_BACKEND),
            Asset(name="Payments Service", asset_type=AssetType.APPLICATION,
                  exposure_level=ExposureLevel.INTERNAL, criticality=AssetCriticality.PAYMENT_PAYROLL),
            Asset(name="Ledger DB", asset_type=AssetType.DATABASE,
                  exposure_level=ExposureLevel.ISOLATED, criticality=AssetCriticality.PAYMENT_PAYROLL),
        ])
        s.commit()

    def edge_set():
        with Session(sync_engine) as s:
            rows = s.execute(
                select(TopologyEdge.source_asset_id, TopologyEdge.target_asset_id,
                       TopologyEdge.protocol, TopologyEdge.metadata_json)
            ).all()
        assert rows and all(r.metadata_json.get("origin") == "auto_generated" for r in rows)
        return {(r.source_asset_id, r.target_asset_id, r.protocol) for r in rows}

    with app_runner() as client:  # lifespan hydration generates + persists edges
        stats = client.get("/api/twin/stats", headers=admin).json()
        assert stats["source"] == "database"
        assert stats["total_assets"] == 4
        assert stats["is_connected"] is True
    first = edge_set()

    with Session(sync_engine) as s:
        s.query(TopologyEdge).delete()
        s.commit()

    with app_runner() as client:
        assert client.get("/api/twin/stats", headers=admin).json()["total_connections"] == len(first)
    assert edge_set() == first  # deterministic


def test_sample_fallback_only_when_no_assets(app_runner, admin, sync_engine):
    with Session(sync_engine) as s:
        s.query(TopologyEdge).delete()
        s.query(Asset).delete()
        s.commit()

    with app_runner() as client:
        stats = client.get("/api/twin/stats", headers=admin).json()
        assert stats["source"] in ("sample", "file")
        assert stats["total_assets"] > 0

    with Session(sync_engine) as s:  # fallback is in-memory only
        assert s.scalar(select(func.count(Asset.id))) == 0
        assert s.scalar(select(func.count(TopologyEdge.id))) == 0

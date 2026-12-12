"""
Milestone P3-A: human-in-the-loop approval workflow + SOAR containment connectors.

Runs against the isolated temporary SQLite DB from conftest.py (never
backend/contexta.db). Outbound EDR / firewall / webhook calls go through an
``httpx.MockTransport`` installed on ``connectors.client_factory`` — the real
connector code builds and sends real HTTP requests; nothing reaches the network.
"""

import inspect
import json
import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import NullPool

import app.database as database
import app.main as main_module
import app.models  # noqa: F401
import app.playbooks.connectors as connectors
import app.playbooks.engine as engine_module
import app.services.playbook_service as playbook_service_module
from app.config import get_settings
from app.models.asset import Asset, AssetCriticality, AssetType, ExposureLevel
from app.models.incident import Incident, IncidentSeverity
from app.models.ledger import LedgerBlock
from app.models.playbook import Playbook, PlaybookExecution, PlaybookStatus
from tests.auth_helpers import auth_headers_for, create_user

ASYNC_URL = os.environ["DATABASE_URL"]
SYNC_URL = os.environ["DATABASE_SYNC_URL"]
EDR_URL = "https://edr.example.test/api/v1/isolate"
FW_URL = "https://fw.example.test/api/v1/block?key=SECRET"
HOOK_URL = "https://soar.example.test/hooks/contexta"
ATTACKER_IP = "203.0.113.77"


# ── fixtures ────────────────────────────────────────────────────────────────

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
    try:
        yield TestClient(main_module.app)
    finally:
        mp.undo()


@pytest.fixture(scope="module")
def users(sync_engine):
    executor, peer, admin, viewer = (create_user(r) for r in ("analyst", "analyst", "admin", "viewer"))
    return {
        "executor": auth_headers_for(executor), "peer": auth_headers_for(peer),
        "admin": auth_headers_for(admin), "viewer": auth_headers_for(viewer),
        "admin_id": str(admin.id), "peer_id": str(peer.id),
    }


class _Calls(list):
    """Recorded outbound requests; set ``status["code"]`` to force an upstream error."""

    def __init__(self):
        super().__init__()
        self.status = {"code": 200}


@pytest.fixture
def http_calls(monkeypatch):
    calls = _Calls()

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        if calls.status["code"] >= 300:
            return httpx.Response(calls.status["code"], json={"error": "upstream failure"})
        return httpx.Response(200, json={"accepted": True, "ticket": f"T-{len(calls)}"})

    monkeypatch.setattr(connectors, "client_factory",
                        lambda timeout: httpx.AsyncClient(transport=httpx.MockTransport(handler), timeout=timeout))
    return calls


@pytest.fixture
def live_connectors(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "edr_api_url", EDR_URL)
    monkeypatch.setattr(s, "firewall_api_url", FW_URL)
    monkeypatch.setattr(s, "soar_webhook_url", HOOK_URL)
    monkeypatch.setattr(s, "soar_api_token", "test-soar-token")


@pytest.fixture
def no_connectors(monkeypatch):
    s = get_settings()
    for attr in ("edr_api_url", "firewall_api_url", "soar_webhook_url", "soar_api_token"):
        monkeypatch.setattr(s, attr, None)


def _make(sync_engine, *, criticality, severity, steps, hostname=None, iocs=None):
    tag = uuid.uuid4().hex[:8]
    with Session(sync_engine, expire_on_commit=False) as s:
        asset = Asset(name=f"asset-{tag}", hostname=hostname or f"host-{tag}.corp.example",
                      asset_type=AssetType.DATABASE, exposure_level=ExposureLevel.INTERNAL, criticality=criticality)
        s.add(asset)
        s.flush()
        incident = Incident(title=f"Containment test {tag}", severity=severity, affected_assets=[str(asset.id)],
                            iocs=iocs if iocs is not None else {"ips": [ATTACKER_IP]})
        playbook = Playbook(name=f"HITL playbook {tag}", category="incident_response", steps=steps, is_active=True)
        s.add_all([incident, playbook])
        s.commit()
        return {"incident_id": str(incident.id), "playbook_id": str(playbook.id), "asset": asset}


CONTAINMENT_STEPS = [
    {"order": 1, "name": "Collect Forensics", "action": "collect_forensics", "parameters": {}, "on_failure": "continue"},
    {"order": 2, "name": "Isolate Host", "action": "isolate_host", "parameters": {}, "on_failure": "stop"},
    {"order": 3, "name": "Notify SOC", "action": "notify", "parameters": {"channels": ["slack"]}, "on_failure": "continue"},
]


def _execute(client, headers, ctx, parameters=None):
    resp = client.post(f"/api/playbooks/{ctx['playbook_id']}/execute", headers=headers,
                       json={"incident_id": ctx["incident_id"], "parameters": parameters or {}})
    assert resp.status_code == 200, resp.text
    return resp.json()


def _ledger(sync_engine, action_type, execution_id):
    with Session(sync_engine) as s:
        return [json.loads(b.data)["data"] for b in s.scalars(
            select(LedgerBlock).where(LedgerBlock.action_type == action_type,
                                      LedgerBlock.resource_id == execution_id)).all()]


# ── 1. destructive step pauses with a preview + ledger record ──────────────

def test_destructive_step_pauses_for_approval(client, users, sync_engine, http_calls, live_connectors):
    ctx = _make(sync_engine, criticality=AssetCriticality.PAYMENT_PAYROLL, severity=IncidentSeverity.HIGH,
                steps=CONTAINMENT_STEPS, hostname="pay-db-01.corp.example")
    body = _execute(client, users["executor"], ctx)

    assert body["status"] == "pending_approval"
    assert body["requires_approval"] is True
    assert body["pending_step_index"] == 1
    preview = body["dry_run_preview"]
    assert preview["action"] == "isolate_host"
    assert preview["target"] == "pay-db-01.corp.example"
    assert preview["target_asset"]["id"] == str(ctx["asset"].id)
    assert preview["mode"] == "live" and preview["will_dispatch"] is True
    assert preview["endpoint"] == EDR_URL
    assert "un-isolate" in preview["rollback_plan"]
    assert preview["approval_policy"]["required_role"] == "admin"

    statuses = [(r["action"], r["status"]) for r in body["step_results"]]
    assert statuses == [("collect_forensics", "dry_run"), ("isolate_host", "awaiting_approval")]
    assert body["step_results"][0]["output"]["reason"] == "no_connector_for_action"
    assert http_calls == []  # nothing destructive (or otherwise) was sent before approval

    requested = _ledger(sync_engine, "playbook_approval_requested", body["id"])
    assert len(requested) == 1 and requested[0]["action"] == "isolate_host"
    assert requested[0]["target"] == "pay-db-01.corp.example"

    queue = client.get("/api/playbooks/executions", headers=users["peer"], params={"status": "pending_approval"}).json()
    item = next(i for i in queue["items"] if i["id"] == body["id"])
    assert item["playbook_name"].startswith("HITL playbook") and item["dry_run_preview"]["action"] == "isolate_host"
    assert all(i["status"] == "pending_approval" for i in queue["items"])


# ── 2. RBAC: analyst 403 on Tier-0, admin 200 dispatches + completes ───────

def test_critical_asset_requires_admin_and_admin_approval_dispatches(client, users, sync_engine, http_calls, live_connectors):
    ctx = _make(sync_engine, criticality=AssetCriticality.PAYMENT_PAYROLL, severity=IncidentSeverity.HIGH,
                steps=CONTAINMENT_STEPS, hostname="pay-db-02.corp.example")
    execution_id = _execute(client, users["executor"], ctx)["id"]

    denied = client.post(f"/api/playbooks/executions/{execution_id}/approve", headers=users["peer"])
    assert denied.status_code == 403 and "Admin approval required" in denied.json()["detail"]
    assert client.post(f"/api/playbooks/executions/{execution_id}/approve", headers=users["viewer"]).status_code == 403
    assert client.post(f"/api/playbooks/executions/{execution_id}/approve").status_code == 401
    assert http_calls == []

    approved = client.post(f"/api/playbooks/executions/{execution_id}/approve", headers=users["admin"])
    assert approved.status_code == 200, approved.text
    body = approved.json()
    assert body["status"] == "completed"
    assert body["approved_by"] == users["admin_id"] and body["approved_at"]
    assert body["pending_step_index"] is None

    # EDR isolation, then the webhook notification — real requests through the connector.
    assert [str(r.url) for r in http_calls] == [EDR_URL, HOOK_URL]
    edr = http_calls[0]
    edr_body = json.loads(edr.content)
    assert edr_body["action"] == "isolate" and edr_body["host"] == "pay-db-02.corp.example"
    assert edr_body["asset_id"] == str(ctx["asset"].id) and edr_body["approved_by"] == users["admin_id"]
    assert edr.headers["Authorization"] == "Bearer test-soar-token"
    assert edr.headers["Idempotency-Key"] == f"{execution_id}:1"
    assert json.loads(http_calls[1].content)["event"] == "contexta.playbook.notify"

    steps = {r["action"]: r for r in body["step_results"]}
    assert steps["isolate_host"]["status"] == "completed"
    assert steps["isolate_host"]["output"]["dispatched"] is True and steps["isolate_host"]["output"]["status_code"] == 200
    assert steps["notify"]["status"] == "completed"
    assert body["output"]["approvals"][0]["approver_role"] == "admin"

    approvals = _ledger(sync_engine, "playbook_approved", execution_id)
    assert len(approvals) == 1 and approvals[0]["required_role"] == "admin"
    executed = _ledger(sync_engine, "playbook_action_executed", execution_id)
    assert executed[0]["dispatched"] is True and executed[0]["mode"] == "live"

    again = client.post(f"/api/playbooks/executions/{execution_id}/approve", headers=users["admin"])
    assert again.status_code == 409
    assert len(http_calls) == 2  # no double dispatch


def test_four_eyes_rule_and_dry_run_without_connectors(client, users, sync_engine, http_calls, no_connectors):
    ctx = _make(sync_engine, criticality=AssetCriticality.CRM_HR, severity=IncidentSeverity.MEDIUM,
                steps=CONTAINMENT_STEPS)
    pending = _execute(client, users["executor"], ctx)
    assert pending["dry_run_preview"]["approval_policy"]["required_role"] == "analyst"
    assert pending["dry_run_preview"]["mode"] == "dry_run"

    self_approve = client.post(f"/api/playbooks/executions/{pending['id']}/approve", headers=users["executor"])
    assert self_approve.status_code == 403 and "Four-eyes" in self_approve.json()["detail"]

    body = client.post(f"/api/playbooks/executions/{pending['id']}/approve", headers=users["peer"]).json()
    assert body["status"] == "completed" and body["approved_by"] == users["peer_id"]
    isolate = next(r for r in body["step_results"] if r["action"] == "isolate_host")
    assert isolate["status"] == "dry_run"
    assert isolate["output"] == {**isolate["output"], "mode": "dry_run", "dispatched": False,
                                 "reason": "connector_url_not_configured"}
    assert isolate["output"]["would_send"]["action"] == "isolate"
    assert http_calls == []
    assert _ledger(sync_engine, "playbook_action_executed", pending["id"])[0]["dispatched"] is False


# ── 3. invalid IPs fail validation instead of "succeeding" ──────────────────

@pytest.mark.parametrize("bad", ["999.1.1.1", "not-an-ip", "0.0.0.0/0", "127.0.0.1", "10.0.0.0/8", "224.0.0.1", ""])
def test_block_ip_validation_rejects_bad_targets(bad):
    with pytest.raises(ValueError):
        connectors.validate_ip_target(bad)


def test_block_ip_validation_accepts_real_targets():
    assert connectors.validate_ip_target(" 203.0.113.5 ") == "203.0.113.5"
    assert connectors.validate_ip_target("198.51.100.7/24") == "198.51.100.0/24"
    assert connectors.validate_ip_target("2001:db8::1") == "2001:db8::1"
    with pytest.raises(ValueError):
        connectors.validate_host_target("not a host; rm -rf /")


async def test_dispatch_rejects_invalid_ip_before_any_request(http_calls, live_connectors):
    with pytest.raises(ValueError, match="Invalid IP"):
        await connectors.dispatch_action("block_ip", "300.300.300.300", {})
    assert http_calls == []


def test_invalid_ip_in_playbook_fails_execution_cleanly(client, users, sync_engine, http_calls, live_connectors):
    steps = [{"order": 1, "name": "Block attacker", "action": "block_ip", "parameters": {}, "on_failure": "stop"}]
    ctx = _make(sync_engine, criticality=AssetCriticality.CRM_HR, severity=IncidentSeverity.MEDIUM, steps=steps)
    body = _execute(client, users["executor"], ctx, parameters={"ip": "999.10.10.10"})

    assert body["status"] == "failed"
    assert body["requires_approval"] is False and body["dry_run_preview"] is None
    assert body["step_results"][0]["status"] == "failed"
    assert "Invalid IP address" in body["step_results"][0]["error"]
    assert "Invalid IP address" in body["error_message"]
    assert http_calls == []
    assert _ledger(sync_engine, "playbook_approval_requested", body["id"]) == []
    assert _ledger(sync_engine, "playbook_step_failed", body["id"])[0]["action"] == "block_ip"


def test_valid_block_ip_from_incident_iocs_dispatches_to_firewall(client, users, sync_engine, http_calls, live_connectors):
    steps = [{"order": 1, "name": "Block attacker", "action": "block_ip", "parameters": {}, "on_failure": "stop"}]
    ctx = _make(sync_engine, criticality=AssetCriticality.CRM_HR, severity=IncidentSeverity.MEDIUM, steps=steps)
    pending = _execute(client, users["executor"], ctx)
    assert pending["dry_run_preview"]["target"] == ATTACKER_IP
    assert pending["dry_run_preview"]["endpoint"] == "https://fw.example.test/api/v1/block"  # no query secrets

    body = client.post(f"/api/playbooks/executions/{pending['id']}/approve", headers=users["peer"]).json()
    assert body["status"] == "completed"
    assert len(http_calls) == 1 and json.loads(http_calls[0].content)["cidr"] == ATTACKER_IP


def test_connector_http_error_fails_the_step(client, users, sync_engine, http_calls, live_connectors):
    ctx = _make(sync_engine, criticality=AssetCriticality.CRM_HR, severity=IncidentSeverity.MEDIUM,
                steps=CONTAINMENT_STEPS)
    pending = _execute(client, users["executor"], ctx)
    http_calls.status["code"] = 502
    body = client.post(f"/api/playbooks/executions/{pending['id']}/approve", headers=users["peer"]).json()
    assert body["status"] == "failed"
    isolate = next(r for r in body["step_results"] if r["action"] == "isolate_host")
    assert isolate["status"] == "failed" and "HTTP 502" in isolate["error"]
    assert len(http_calls) == 1  # stopped: the notify step after it never ran


# ── 4. rejection ────────────────────────────────────────────────────────────

def test_reject_cancels_with_reason_and_ledger(client, users, sync_engine, http_calls, live_connectors):
    ctx = _make(sync_engine, criticality=AssetCriticality.PAYMENT_PAYROLL, severity=IncidentSeverity.HIGH,
                steps=CONTAINMENT_STEPS)
    pending = _execute(client, users["executor"], ctx)

    assert client.post(f"/api/playbooks/executions/{pending['id']}/reject", headers=users["peer"],
                       json={"reason": ""}).status_code == 422
    resp = client.post(f"/api/playbooks/executions/{pending['id']}/reject", headers=users["peer"],
                       json={"reason": "False positive: scheduled backup job"})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["status"] == "cancelled"
    assert body["rejection_reason"] == "False positive: scheduled backup job"
    assert body["pending_step_index"] is None
    assert next(r for r in body["step_results"] if r["action"] == "isolate_host")["status"] == "rejected"
    assert http_calls == []

    rejected = _ledger(sync_engine, "playbook_rejected", pending["id"])
    assert len(rejected) == 1 and rejected[0]["reason"] == "False positive: scheduled backup job"

    assert client.post(f"/api/playbooks/executions/{pending['id']}/approve", headers=users["admin"]).status_code == 409
    assert client.post(f"/api/playbooks/executions/{pending['id']}/reject", headers=users["admin"],
                       json={"reason": "again"}).status_code == 409
    assert client.post(f"/api/playbooks/executions/{uuid.uuid4()}/reject", headers=users["admin"],
                       json={"reason": "x"}).status_code == 404


# ── 5. no faked execution ───────────────────────────────────────────────────

def test_no_sleep_based_fake_execution():
    for module in (playbook_service_module, connectors, engine_module):
        assert "asyncio.sleep" not in inspect.getsource(module), module.__name__


def test_legacy_engine_never_claims_containment():
    result = engine_module.PlaybookEngine().execute(
        {"id": "pb", "steps": [
            {"order": 1, "name": "Block", "action_type": "automated", "automation_script": "block_iocs.py"},
            {"order": 2, "name": "Notify", "action_type": "automated", "automation_script": "notify_ir_team.py"},
        ]},
        {"id": "inc-1", "iocs": {"ips": [ATTACKER_IP, "not-an-ip"]}},
    )
    block = result["results"][0]
    assert block["status"] == "approval_required" and block["detail"].startswith("Not dispatched")
    assert [p["target"] for p in block["previews"]] == [ATTACKER_IP]
    assert block["invalid_targets"][0]["target"] == "not-an-ip"
    assert result["steps_awaiting_approval"] == 1 and result["steps_executed"] == 1

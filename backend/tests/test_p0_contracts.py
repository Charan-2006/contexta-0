"""
Contract alignment tests for Milestone P0-B.

Verifies that incident closing, playbook execution, and digital twin simulation
endpoints accept frontend JSON request bodies while preserving query-param callers
against an isolated temporary SQLite database.
"""

from uuid import uuid4
import httpx
import pytest

from app.main import app
from app.database import init_db, AsyncSessionLocal
from app.services.playbook_service import PlaybookService


@pytest.fixture
async def auth_context():
    """Initialize isolated test DB, seed default playbooks, and return auth headers."""
    await init_db()

    async with AsyncSessionLocal() as db:
        ps = PlaybookService(db)
        playbooks = await ps.create_default_playbooks()
        await db.commit()
        playbook_id = str(playbooks[0].id)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        suffix = uuid4().hex[:8]
        email = f"p0b_{suffix}@contexta.io"
        password = "ContractTestPassword123!"

        reg_resp = await client.post(
            "/api/auth/register",
            json={
                "email": email,
                "username": f"p0b_{suffix}",
                "password": password,
                "full_name": "P0-B Tester",
                "role": "analyst",
            },
        )
        assert reg_resp.status_code in (200, 201), reg_resp.text

        login_resp = await client.post(
            "/api/auth/login",
            data={"username": email, "password": password},
        )
        assert login_resp.status_code == 200, login_resp.text
        token = login_resp.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        yield client, headers, playbook_id


async def _create_test_incident(client: httpx.AsyncClient, headers: dict) -> str:
    resp = await client.post(
        "/api/incidents/",
        headers=headers,
        json={
            "title": f"P0-B Contract Incident {uuid4().hex[:6]}",
            "description": "Created during P0-B contract alignment test.",
            "severity": "high",
            "affected_assets": [],
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()["id"]


async def test_close_incident_accepts_json_resolution_notes(auth_context):
    """POST /api/incidents/{id}/close returns 200 with {"resolution_notes": ...}."""
    client, headers, _ = auth_context
    incident_id = await _create_test_incident(client, headers)

    resp = await client.post(
        f"/api/incidents/{incident_id}/close",
        headers=headers,
        json={"resolution_notes": "Resolved"},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["incident_id"] == incident_id


async def test_close_incident_accepts_json_resolution_alias(auth_context):
    """POST /api/incidents/{id}/close returns 200 with {"resolution": ...}."""
    client, headers, _ = auth_context
    incident_id = await _create_test_incident(client, headers)

    resp = await client.post(
        f"/api/incidents/{incident_id}/close",
        headers=headers,
        json={"resolution": "Resolved"},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["incident_id"] == incident_id


async def test_close_incident_preserves_query_param(auth_context):
    """POST /api/incidents/{id}/close still supports ?resolution_notes=... query callers."""
    client, headers, _ = auth_context
    incident_id = await _create_test_incident(client, headers)

    resp = await client.post(
        f"/api/incidents/{incident_id}/close?resolution_notes=Resolved+via+query",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text


async def test_execute_playbook_accepts_json_incident_id_and_standalone(auth_context):
    """POST /api/playbooks/{id}/execute returns 200/201 with JSON incident_id or standalone."""
    client, headers, playbook_id = auth_context
    incident_id = await _create_test_incident(client, headers)

    resp_with_incident = await client.post(
        f"/api/playbooks/{playbook_id}/execute",
        headers=headers,
        json={"incident_id": incident_id, "parameters": {"source": "test_p0_contracts"}},
    )
    assert resp_with_incident.status_code in (200, 201), resp_with_incident.text
    assert str(resp_with_incident.json()["incident_id"]) == incident_id

    resp_standalone = await client.post(
        f"/api/playbooks/{playbook_id}/execute",
        headers=headers,
        json={"parameters": {"source": "ActionsView"}},
    )
    assert resp_standalone.status_code in (200, 201), resp_standalone.text
    assert resp_standalone.json()["incident_id"] is None


async def test_twin_simulate_accepts_json_body_and_query_params(auth_context):
    """POST /api/twin/simulate returns 200 with JSON body and preserves query params."""
    client, headers, _ = auth_context

    json_resp = await client.post(
        "/api/twin/simulate",
        headers=headers,
        json={
            "attack_type": "ransomware",
            "entry_point": "external_firewall",
            "target_asset_id": "db_server_1",
        },
    )
    assert json_resp.status_code == 200, json_resp.text
    payload = json_resp.json()
    assert payload["attack_type"] == "ransomware"
    assert payload["entry_point"] == "external_firewall"
    assert payload["target"] == "db_server_1"

    query_resp = await client.post(
        "/api/twin/simulate?attack_type=apt&entry_point=external_firewall",
        headers=headers,
    )
    assert query_resp.status_code == 200, query_resp.text

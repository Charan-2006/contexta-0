"""
Milestone P1-C tests: Real DB-aggregated reports (/api/reports/summary & /export)
and persisted platform settings (/api/settings).

Runs strictly against the isolated temporary SQLite DB configured in conftest.py
(never backend/contexta.db).
"""

import os
from datetime import datetime, timedelta
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import func, select

from app.auth.jwt import create_tokens_for_user
from app.database import AsyncSessionLocal, init_db
from app.main import app
from app.models.asset import Asset, AssetCriticality, AssetType, ExposureLevel
from app.models.incident import Incident, IncidentAnalysis, IncidentSeverity, IncidentStatus
from app.models.log import LogCategory, LogSeverity, SecurityLog
from app.models.risk import Risk, RiskStatus
from app.models.user import User, UserRole


@pytest.fixture
async def reports_test_context():
    """Initialize isolated temp DB and yield client + analyst & admin auth headers."""
    assert "contexta.db" not in os.environ["DATABASE_URL"]
    await init_db()

    admin_id = uuid4()
    async with AsyncSessionLocal() as db:
        admin_user = User(
            id=admin_id,
            email=f"p1c_admin_{admin_id.hex[:6]}@contexta.io",
            username=f"p1c_admin_{admin_id.hex[:6]}",
            hashed_password="not-used-for-direct-token",
            full_name="P1-C Admin",
            role=UserRole.ADMIN,
            is_active=True,
            is_verified=True,
        )
        db.add(admin_user)
        await db.commit()

    admin_tokens = create_tokens_for_user(
        user_id=str(admin_id),
        email=f"p1c_admin_{admin_id.hex[:6]}@contexta.io",
        role="admin",
    )
    admin_headers = {"Authorization": f"Bearer {admin_tokens.access_token}"}

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        suffix = uuid4().hex[:8]
        email = f"p1c_analyst_{suffix}@contexta.io"
        password = "ReportsSettingsPass123!"

        reg = await client.post(
            "/api/auth/register",
            json={
                "email": email,
                "username": f"p1c_{suffix}",
                "password": password,
                "full_name": "P1-C Analyst",
                "role": "analyst",
            },
        )
        assert reg.status_code in (200, 201), reg.text

        login = await client.post(
            "/api/auth/login",
            data={"username": email, "password": password},
        )
        assert login.status_code == 200, login.text
        analyst_headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

        yield client, analyst_headers, admin_headers


async def test_reports_endpoints_require_auth(reports_test_context):
    """Unauthenticated requests to /api/reports/* must return 401."""
    client, _, _ = reports_test_context

    assert (await client.get("/api/reports/summary")).status_code == 401
    assert (await client.get("/api/reports/export?format=csv")).status_code == 401
    assert (await client.get("/api/settings")).status_code == 401


async def test_reports_summary_and_export_reflect_real_db_rows(reports_test_context):
    """Summary & CSV/JSON export must match actual DB counts and real MTTD/MTTR timestamps."""
    client, analyst_headers, _ = reports_test_context

    now = datetime.utcnow()
    asset_id = uuid4()
    open_inc_id = uuid4()
    resolved_inc_id = uuid4()
    risk_id = uuid4()

    async with AsyncSessionLocal() as db:
        asset = Asset(
            id=asset_id,
            name=f"P1C Critical DB {uuid4().hex[:6]}",
            hostname=f"p1c-db-{uuid4().hex[:6]}.internal",
            ip_address="10.77.1.25",
            asset_type=AssetType.DATABASE,
            os="Linux",
            exposure_level=ExposureLevel.INTERNAL,
            criticality=AssetCriticality.PAYMENT_PAYROLL,
            daily_revenue_impact=12.5,
            is_active=True,
        )
        open_inc = Incident(
            id=open_inc_id,
            title="P1C Open Incident",
            description="Open incident for summary test",
            status=IncidentStatus.OPEN,
            severity=IncidentSeverity.CRITICAL,
            created_at=now - timedelta(seconds=120),
            updated_at=now - timedelta(seconds=120),
        )
        resolved_inc = Incident(
            id=resolved_inc_id,
            title="P1C Resolved Incident",
            description="Resolved incident for MTTR verification",
            status=IncidentStatus.RESOLVED,
            severity=IncidentSeverity.HIGH,
            created_at=now - timedelta(seconds=300),
            updated_at=now,
            resolved_at=now,
        )
        analysis = IncidentAnalysis(
            id=uuid4(),
            incident_id=open_inc_id,
            agent_type="analyst",
            analysis_result={"summary": "triaged"},
            confidence_score=0.9,
            recommendations=["Isolate host"],
            created_at=now - timedelta(seconds=90),  # 30s detection delta
            updated_at=now - timedelta(seconds=90),
        )
        risk = Risk(
            id=risk_id,
            title="P1C Critical Risk",
            description="High BWVS risk",
            asset_id=asset_id,
            bwvs_score=91.0,
            priority_score=91.0,
            status=RiskStatus.ACTIVE,
            first_seen=now,
            last_seen=now,
        )
        log_row = SecurityLog(
            id=uuid4(),
            source="p1c-siem",
            category=LogCategory.MALWARE_ALERT,
            severity=LogSeverity.CRITICAL,
            message="P1C test malware log",
            asset_id=asset_id,
            created_at=now,
            updated_at=now,
        )
        db.add_all([asset, open_inc, resolved_inc, analysis, risk, log_row])
        await db.commit()

        expected_inc_total = int((await db.execute(select(func.count(Incident.id)))).scalar() or 0)
        expected_risk_total = int((await db.execute(select(func.count(Risk.id)))).scalar() or 0)
        expected_asset_total = int((await db.execute(select(func.count(Asset.id)))).scalar() or 0)
        expected_log_total = int((await db.execute(select(func.count(SecurityLog.id)))).scalar() or 0)

    summary_resp = await client.get("/api/reports/summary", headers=analyst_headers)
    assert summary_resp.status_code == 200, summary_resp.text
    summary = summary_resp.json()

    assert summary["incidents"]["total"] == expected_inc_total
    assert summary["incidents"]["resolved"] >= 1
    assert summary["incidents"]["open"] >= 1
    assert summary["incidents"]["mttd_seconds"] is not None
    assert summary["incidents"]["mttd_seconds"] >= 0
    assert summary["incidents"]["mttr_seconds"] is not None
    assert summary["incidents"]["mttr_seconds"] >= 0
    assert summary["risks"]["total"] == expected_risk_total
    assert summary["risks"]["by_severity"]["critical"] >= 1
    assert summary["assets"]["total"] == expected_asset_total
    assert summary["assets"]["total_daily_revenue_impact"] >= 12.5
    assert summary["security_logs"]["total"] == expected_log_total
    assert isinstance(summary["ledger_blocks"]["count"], int)

    csv_resp = await client.get("/api/reports/export?format=csv", headers=analyst_headers)
    assert csv_resp.status_code == 200, csv_resp.text
    assert "text/csv" in csv_resp.headers["content-type"]
    assert "P1C Open Incident" in csv_resp.text
    assert "P1C Critical Risk" in csv_resp.text

    json_resp = await client.get("/api/reports/export?format=json", headers=analyst_headers)
    assert json_resp.status_code == 200, json_resp.text
    exported = json_resp.json()
    assert exported["summary"]["incidents"]["total"] == expected_inc_total
    assert len(exported["recent_incidents"]) >= 2


async def test_settings_defaults_rbac_and_persistence(reports_test_context):
    """GET /api/settings returns defaults; PUT forbids analyst (403) and persists for admin."""
    client, analyst_headers, admin_headers = reports_test_context

    get_initial = await client.get("/api/settings", headers=analyst_headers)
    assert get_initial.status_code == 200, get_initial.text
    initial_data = get_initial.json()
    assert "alertThreshold" in initial_data["settings"]
    assert initial_data["settings"]["logLevel"] in ("DEBUG", "INFO", "WARNING", "ERROR")

    analyst_put = await client.put(
        "/api/settings",
        headers=analyst_headers,
        json={"settings": {"alertThreshold": "critical"}},
    )
    assert analyst_put.status_code == 403

    admin_put = await client.put(
        "/api/settings",
        headers=admin_headers,
        json={
            "settings": {
                "alertThreshold": "critical",
                "logLevel": "WARNING",
                "sessionTimeout": "120",
                "emailAlerts": False,
            }
        },
    )
    assert admin_put.status_code == 200, admin_put.text
    updated = admin_put.json()["settings"]
    assert updated["alertThreshold"] == "critical"
    assert updated["logLevel"] == "WARNING"
    assert updated["sessionTimeout"] == "120"
    assert updated["emailAlerts"] is False

    get_persisted = await client.get("/api/settings", headers=analyst_headers)
    assert get_persisted.status_code == 200, get_persisted.text
    persisted_settings = get_persisted.json()["settings"]
    assert persisted_settings["alertThreshold"] == "critical"
    assert persisted_settings["logLevel"] == "WARNING"
    assert persisted_settings["emailAlerts"] is False

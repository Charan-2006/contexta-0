"""
Milestone P1-A tests: SIEM log ingestion/query routes, asset IP correlation,
real DB log statistics, and repaired APScheduler background jobs.

Runs strictly against the isolated temporary SQLite database configured in
conftest.py (never backend/contexta.db).
"""

import os
from datetime import datetime, timedelta
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import func, select

from app.database import AsyncSessionLocal, init_db
from app.main import app
from app.models.asset import Asset, AssetCriticality, AssetType, ExposureLevel
from app.models.cve import CVE
from app.models.log import LogSeverity, SecurityLog
from app.models.risk import Risk, RiskScore, RiskStatus
from app.twin.engine import get_twin_engine
from app.workers import scheduler
from app.workers.scheduler import (
    generate_logs_job,
    recalculate_risks_job,
    sync_digital_twin_job,
    verify_chain_job,
)


@pytest.fixture
async def client_and_auth():
    """Initialize isolated temp DB and yield AsyncClient + Bearer headers."""
    assert "contexta.db" not in os.environ["DATABASE_URL"]
    await init_db()

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        suffix = uuid4().hex[:8]
        email = f"p1a_{suffix}@contexta.io"
        password = "LogsTestPassword123!"

        reg = await client.post(
            "/api/auth/register",
            json={
                "email": email,
                "username": f"p1a_{suffix}",
                "password": password,
                "full_name": "P1-A Log Analyst",
                "role": "analyst",
            },
        )
        assert reg.status_code in (200, 201), reg.text

        login = await client.post(
            "/api/auth/login",
            data={"username": email, "password": password},
        )
        assert login.status_code == 200, login.text
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

        yield client, headers


async def test_logs_endpoints_require_authentication(client_and_auth):
    """Unauthenticated requests to /api/logs* must return 401."""
    client, _ = client_and_auth

    r_ingest = await client.post(
        "/api/logs/ingest",
        json={"source": "firewall", "message": "Unauthenticated test"},
    )
    assert r_ingest.status_code == 401

    r_list = await client.get("/api/logs")
    assert r_list.status_code == 401

    r_stats = await client.get("/api/logs/stats")
    assert r_stats.status_code == 401


async def test_ingest_single_and_batch_filters_and_stats(client_and_auth):
    """Ingest single + batch events, correlate asset IP, filter logs, and verify stats."""
    client, headers = client_and_auth

    unique_ip = "10.99.88.77"
    asset_resp = await client.post(
        "/api/assets/",
        headers=headers,
        json={
            "name": f"SIEM Correlated Host {uuid4().hex[:6]}",
            "hostname": f"siem-host-{uuid4().hex[:6]}.corp.local",
            "ip_address": unique_ip,
            "asset_type": "server",
            "os": "Ubuntu 22.04",
            "software": ["nginx"],
            "exposure_level": "internal",
            "criticality": "core_backend",
            "daily_revenue_impact": 6.0,
        },
    )
    assert asset_resp.status_code == 201, asset_resp.text
    asset_id = asset_resp.json()["id"]

    # 1) Single log ingest matching asset destination_ip
    single_marker = f"single-port-scan-{uuid4().hex[:6]}"
    single_resp = await client.post(
        "/api/logs/ingest",
        headers=headers,
        json={
            "timestamp": datetime.utcnow().isoformat() + "Z",
            "source": "firewall-p1a",
            "event_type": "port_scan",
            "severity": "high",
            "source_ip": "185.220.101.42",
            "destination_ip": unique_ip,
            "user_name": "scanner_bot",
            "message": f"Detected {single_marker} against app server",
            "raw_data": {"ports": [22, 443], "proto": "tcp"},
        },
    )
    assert single_resp.status_code == 201, single_resp.text
    single_body = single_resp.json()
    assert single_body["ingested"] == 1
    assert single_body["correlated_assets"] == 1
    assert len(single_body["ids"]) == 1

    # 2) Batch ingest (one older than 24h to verify recent_24h cutoff)
    old_ts = (datetime.utcnow() - timedelta(hours=36)).isoformat()
    batch_marker = f"ransomware-drop-{uuid4().hex[:6]}"
    batch_resp = await client.post(
        "/api/logs/ingest",
        headers=headers,
        json={
            "logs": [
                {
                    "timestamp": datetime.utcnow().isoformat(),
                    "source": "edr-p1a",
                    "event_type": "malware_alert",
                    "severity": "critical",
                    "source_ip": unique_ip,
                    "user_name": "svc_app",
                    "message": f"Blocked {batch_marker} payload",
                    "raw_data": {"sha256": "deadbeef"},
                },
                {
                    "timestamp": old_ts,
                    "source": "proxy-p1a",
                    "event_type": "anomaly",
                    "severity": "low",
                    "source_ip": "10.0.5.99",
                    "message": "Historical outbound connection older than 24h",
                },
            ]
        },
    )
    assert batch_resp.status_code == 201, batch_resp.text
    batch_body = batch_resp.json()
    assert batch_body["ingested"] == 2
    assert batch_body["correlated_assets"] == 1

    # 3) Filter queries
    by_sev = await client.get("/api/logs?severity=critical", headers=headers)
    assert by_sev.status_code == 200, by_sev.text
    crit_items = by_sev.json()["items"]
    assert any(batch_marker in item["message"] for item in crit_items)

    by_src = await client.get("/api/logs?source=firewall-p1a", headers=headers)
    assert by_src.status_code == 200, by_src.text
    fw_items = by_src.json()["items"]
    assert len(fw_items) >= 1
    matched_fw = next(item for item in fw_items if single_marker in item["message"])
    assert matched_fw["asset_id"] == asset_id
    assert matched_fw["is_correlated"] == "true"
    assert matched_fw["username"] == "scanner_bot"
    assert matched_fw["raw_log"]["ports"] == [22, 443]

    by_search = await client.get(f"/api/logs?search={single_marker}", headers=headers)
    assert by_search.status_code == 200, by_search.text
    assert by_search.json()["total"] == 1

    by_asset = await client.get(f"/api/logs?asset_id={asset_id}", headers=headers)
    assert by_asset.status_code == 200, by_asset.text
    assert by_asset.json()["total"] == 2

    # 4) Stats verification against direct DB count
    stats_resp = await client.get("/api/logs/stats", headers=headers)
    assert stats_resp.status_code == 200, stats_resp.text
    stats = stats_resp.json()

    async with AsyncSessionLocal() as db:
        db_total = int((await db.execute(select(func.count(SecurityLog.id)))).scalar() or 0)
        db_crit = int(
            (
                await db.execute(
                    select(func.count(SecurityLog.id)).where(
                        SecurityLog.severity == LogSeverity.CRITICAL
                    )
                )
            ).scalar()
            or 0
        )

    assert stats["total"] == db_total
    assert stats["by_severity"]["critical"] == db_crit
    assert stats["by_source"]["firewall-p1a"] >= 1
    assert stats["by_source"]["edr-p1a"] >= 1
    assert stats["recent_24h"] < stats["total"]  # 36h-old entry excluded from 24h count


async def test_repaired_scheduler_jobs_execute_cleanly(monkeypatch):
    """All repaired APScheduler jobs complete without errors and persist expected state."""
    await init_db()

    # Seed minimal Asset + CVE + Risk for recalculation and log association
    risk_id = uuid4()
    async with AsyncSessionLocal() as db:
        asset = Asset(
            id=uuid4(),
            name="Scheduler Test Core DB",
            hostname=f"sched-db-{uuid4().hex[:6]}.internal",
            ip_address="10.88.1.10",
            asset_type=AssetType.DATABASE,
            os="Linux",
            software=["postgresql"],
            exposure_level=ExposureLevel.INTERNAL,
            criticality=AssetCriticality.PAYMENT_PAYROLL,
            daily_revenue_impact=15.0,
            is_active=True,
        )
        cve = CVE(
            id=uuid4(),
            cve_id=f"CVE-2026-{uuid4().hex[:4].upper()}",
            description="Critical SQL engine flaw",
            cvss_score=9.4,
            severity="CRITICAL",
            affected_software=["postgresql"],
            has_exploit=True,
            cisa_kev=True,
        )
        risk = Risk(
            id=risk_id,
            title="Scheduler Test Risk",
            description="Risk used to verify recalculate_risks_job",
            cve_id=cve.id,
            asset_id=asset.id,
            bwvs_score=0.0,
            priority_score=0.0,
            ai_relevance_score=80.0,
            status=RiskStatus.ACTIVE,
            first_seen=datetime.utcnow(),
            last_seen=datetime.utcnow(),
        )
        db.add_all([asset, cve, risk])
        await db.commit()

        before_logs = int((await db.execute(select(func.count(SecurityLog.id)))).scalar() or 0)
        before_scores = int(
            (
                await db.execute(
                    select(func.count(RiskScore.id)).where(RiskScore.risk_id == risk_id)
                )
            ).scalar()
            or 0
        )

    # 1) generate_logs_job skips outside development mode
    monkeypatch.setattr(scheduler.settings, "app_env", "production")
    await generate_logs_job()
    async with AsyncSessionLocal() as db:
        after_prod_logs = int((await db.execute(select(func.count(SecurityLog.id)))).scalar() or 0)
    assert after_prod_logs == before_logs

    # 2) generate_logs_job generates and persists 10 logs in development mode
    monkeypatch.setattr(scheduler.settings, "app_env", "development")
    await generate_logs_job()
    async with AsyncSessionLocal() as db:
        after_dev_logs = int((await db.execute(select(func.count(SecurityLog.id)))).scalar() or 0)
    assert after_dev_logs == before_logs + 10

    # 3) recalculate_risks_job updates BWVS, priority_score, RiskScore history & Top 10
    await recalculate_risks_job()
    async with AsyncSessionLocal() as db:
        updated_risk = (
            await db.execute(select(Risk).where(Risk.id == risk_id))
        ).scalar_one()
        after_scores = int(
            (
                await db.execute(
                    select(func.count(RiskScore.id)).where(RiskScore.risk_id == risk_id)
                )
            ).scalar()
            or 0
        )
    assert updated_risk.bwvs_score > 0
    assert updated_risk.priority_score > 0
    assert after_scores == before_scores + 1

    # 4) sync_digital_twin_job & verify_chain_job complete without error
    await sync_digital_twin_job()
    assert get_twin_engine().graph.number_of_nodes() > 0

    await verify_chain_job()

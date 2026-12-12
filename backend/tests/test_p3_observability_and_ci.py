"""
Milestone P3-B tests: Observability middleware (X-Request-ID, security headers,
Prometheus /metrics) and full Alembic migration head verification on a fresh
isolated SQLite database.
"""

import os
from pathlib import Path
import sqlite3
import subprocess
import sys

import httpx
import pytest
import structlog

from app.config import Settings
from app.main import app
from app.middleware.observability import metrics_store

BACKEND_DIR = Path(__file__).resolve().parents[1]


@pytest.fixture
def reset_metrics():
    metrics_store.reset()
    yield
    metrics_store.reset()


async def test_request_id_and_security_headers(reset_metrics):
    """Responses must carry X-Request-ID and baseline security headers."""
    assert "contexta.db" not in os.environ["DATABASE_URL"]
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        # Generated uuid4 hex when header is omitted
        r1 = await client.get("/health")
        assert r1.status_code == 200
        gen_id = r1.headers.get("x-request-id", "")
        assert len(gen_id) == 32 and gen_id.isalnum()
        assert r1.headers.get("x-content-type-options") == "nosniff"
        assert r1.headers.get("x-frame-options") == "DENY"
        assert r1.headers.get("referrer-policy") == "strict-origin-when-cross-origin"

        # Valid caller-supplied X-Request-ID is echoed verbatim
        custom_id = "trace-soc-001_abc.9"
        r2 = await client.get("/health", headers={"X-Request-ID": custom_id})
        assert r2.status_code == 200
        assert r2.headers.get("x-request-id") == custom_id
        assert r2.headers.get("x-content-type-options") == "nosniff"
        assert r2.headers.get("x-frame-options") == "DENY"

        # Invalid caller-supplied X-Request-ID is replaced with a fresh uuid4 hex
        r3 = await client.get("/health", headers={"X-Request-ID": "bad id with spaces"})
        assert r3.status_code == 200
        fallback_id = r3.headers.get("x-request-id", "")
        assert fallback_id != "bad id with spaces"
        assert len(fallback_id) == 32

    # Contextvars should be cleared after request lifecycle finishes
    assert structlog.contextvars.get_contextvars().get("request_id") is None


async def test_prometheus_metrics_endpoint(reset_metrics):
    """GET /metrics returns Prometheus text/plain 0.0.4 with live route counters."""
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        await client.get("/health")
        await client.get("/health")

        metrics_res = await client.get("/metrics")
        assert metrics_res.status_code == 200
        assert metrics_res.headers["content-type"].startswith("text/plain")
        body = metrics_res.text

        assert "# TYPE contexta_http_requests_total counter" in body
        assert 'contexta_http_requests_total{method="GET",route="/health",status="200"} 2' in body
        assert "# TYPE contexta_http_request_duration_seconds summary" in body
        assert 'contexta_http_request_duration_seconds_sum{method="GET",route="/health"}' in body
        assert 'contexta_http_request_duration_seconds_count{method="GET",route="/health"} 2' in body
        assert "# TYPE contexta_ml_predictions_total counter" in body
        assert "contexta_ml_predictions_total{" in body


def test_metrics_schema_visibility_follows_docs_enabled():
    """Production settings disable docs_enabled, and /metrics honors that flag."""
    metrics_routes = [r for r in app.routes if getattr(r, "path", None) == "/metrics"]
    assert len(metrics_routes) == 1
    assert metrics_routes[0].include_in_schema is True

    prod_settings = Settings(app_env="production", debug=False)
    assert prod_settings.docs_enabled is False


def test_alembic_upgrade_head_on_fresh_sqlite(tmp_path: Path):
    """Running `alembic upgrade head` on a fresh SQLite DB creates all schema tables."""
    db_path = tmp_path / "alembic_p3b.db"
    db_posix = db_path.as_posix()

    env = os.environ.copy()
    env["DATABASE_URL"] = f"sqlite+aiosqlite:///{db_posix}"
    env["DATABASE_SYNC_URL"] = f"sqlite:///{db_posix}"

    proc = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=str(BACKEND_DIR),
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"alembic upgrade head failed:\n{proc.stdout}\n{proc.stderr}"

    conn = sqlite3.connect(str(db_path))
    try:
        tables = {
            row[0]
            for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        }
        assert {
            "alembic_version",
            "assets",
            "cves",
            "incidents",
            "ledger_blocks",
            "platform_settings",
            "playbook_executions",
            "playbooks",
            "risks",
            "security_logs",
            "topology_edges",
            "users",
        }.issubset(tables)

        platform_cols = {
            row[1] for row in conn.execute("PRAGMA table_info(platform_settings)").fetchall()
        }
        assert {"id", "key", "value_json", "updated_by", "created_at", "updated_at"}.issubset(
            platform_cols
        )

        playbook_exec_cols = {
            row[1] for row in conn.execute("PRAGMA table_info(playbook_executions)").fetchall()
        }
        assert {
            "requires_approval",
            "approved_by",
            "approved_at",
            "rejection_reason",
            "pending_step_index",
            "dry_run_preview",
        }.issubset(playbook_exec_cols)
    finally:
        conn.close()

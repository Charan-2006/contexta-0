"""
Pytest configuration and fixtures.
"""

import os
import tempfile

# Point the app at an isolated, throwaway SQLite DB *before* any `app` module is
# imported, so no test can ever touch the developer database (backend/contexta.db).
# Process env vars take precedence over backend/.env in pydantic-settings.
_TEST_DB_DIR = tempfile.mkdtemp(prefix="contexta_test_")
TEST_DB_PATH = os.path.join(_TEST_DB_DIR, "test.db").replace("\\", "/")
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{TEST_DB_PATH}"
os.environ["DATABASE_SYNC_URL"] = f"sqlite:///{TEST_DB_PATH}"
# The whole suite shares one client address; rate limiting is switched on
# explicitly by the tests that exercise it (see test_p0_hardening.py).
os.environ["RATE_LIMIT_ENABLED"] = "false"
# Hermetic: never touch a developer's real Redis. Point at a closed port so the
# in-memory fallbacks are used, unless a test Redis is explicitly provided.
os.environ["REDIS_URL"] = os.environ.get("CONTEXTA_TEST_REDIS_URL", "redis://127.0.0.1:1/0")

import pytest
import asyncio
from typing import Generator, AsyncGenerator

# Configure event loop for async tests
@pytest.fixture(scope="session")
def event_loop() -> Generator:
    """Create event loop for async tests."""
    loop = asyncio.get_event_loop_policy().new_event_loop()
    yield loop
    loop.close()


@pytest.fixture
def sample_incident_data() -> dict:
    """Sample incident data for testing."""
    return {
        "id": "test-incident-001",
        "title": "Test Malware Detection",
        "description": "Malware detected on workstation WS-001",
        "severity": "high",
        "type": "malware",
        "status": "open",
        "affected_assets": ["ws-001"]
    }


@pytest.fixture
def sample_cve_data() -> dict:
    """Sample CVE data for testing."""
    return {
        "cve_id": "CVE-2024-1234",
        "description": "Test vulnerability",
        "cvss_score": 9.8,
        "severity": "critical",
        "published_date": "2024-01-15",
        "affected_products": ["TestProduct 1.0"],
        "exploit_available": True
    }


@pytest.fixture
def sample_asset_data() -> dict:
    """Sample asset data for testing."""
    return {
        "id": "test-asset-001",
        "name": "Test Server",
        "asset_type": "server",
        "criticality": "high",
        "ip_address": "192.168.1.100",
        "hostname": "test-server.local",
        "zone": "internal"
    }

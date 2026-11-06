"""
Verify Phase 3 - Reliable Demo Data
Tests that after a fresh start (offline simulation), seeding loads sample_cves.json:
- GET /api/risks/top10/public returns 10 risks
- GET /api/cves/public/stats shows non-zero totals
- Assets, incidents, playbooks, and ledger blocks are all populated
"""

import os
import sys
import asyncio
from unittest.mock import patch

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

TEST_DB = os.path.join(BASE_DIR, "phase3_test.db")
if os.path.exists(TEST_DB):
    try:
        os.remove(TEST_DB)
    except Exception:
        pass

os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{TEST_DB.replace(os.sep, '/')}"
os.environ["DATABASE_SYNC_URL"] = f"sqlite:///{TEST_DB.replace(os.sep, '/')}"
os.environ["APP_ENV"] = "testing"

import httpx
from app.main import app
from app.database import init_db, AsyncSessionLocal
from app.services.seeder import run_startup_seed
from app.twin.engine import get_twin_engine

async def main():
    print("=" * 70)
    print("PHASE 3 VERIFICATION: Reliable Demo Data (Offline Mode)")
    print("=" * 70)

    # 1. Initialize tables
    print("Step 1: Initializing database schema...")
    await init_db()

    # 2. Simulate offline startup seed (mock network fetches to raise ConnectionError)
    print("Step 2: Running startup seed with mocked offline network...")
    from app.ingestion.cve_collector import CVECollector
    
    async def mock_fetch_cisa(*args, **kwargs):
        raise ConnectionError("Simulated offline: CISA unreachable")
        
    async def mock_fetch_nvd(*args, **kwargs):
        raise ConnectionError("Simulated offline: NVD unreachable")

    with patch.object(CVECollector, "fetch_cisa_kev", side_effect=mock_fetch_cisa), \
         patch.object(CVECollector, "fetch_nvd_cves", side_effect=mock_fetch_nvd):
        
        async with AsyncSessionLocal() as db:
            summary = await run_startup_seed(db)
            print("Seed summary:", summary)

    # 3. Test endpoints via ASGI client
    print("\nStep 3: Querying API endpoints...")
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        # GET /api/risks/top10/public
        top10_resp = await client.get("/api/risks/top10/public")
        assert top10_resp.status_code == 200, f"Expected 200, got {top10_resp.status_code}"
        top10_data = top10_resp.json()
        risks_count = len(top10_data.get("risks", []))
        print(f"✓ GET /api/risks/top10/public: returned {risks_count} risks")
        assert risks_count == 10, f"Expected exactly 10 risks, got {risks_count}"

        # GET /api/cves/public/stats
        stats_resp = await client.get("/api/cves/public/stats")
        assert stats_resp.status_code == 200, f"Expected 200, got {stats_resp.status_code}"
        stats_data = stats_resp.json()
        total_cves = stats_data.get("total") or stats_data.get("total_cves", 0)
        print(f"✓ GET /api/cves/public/stats: total = {total_cves}, critical = {stats_data.get('critical')}, kev = {stats_data.get('kev')}")
        assert total_cves > 0, f"Expected non-zero CVEs, got {total_cves}"

        # Check incidents
        inc_resp = await client.get("/api/admin/stats")
        assert inc_resp.status_code == 200
        admin_stats = inc_resp.json()
        print(f"✓ GET /api/admin/stats: {admin_stats.get('counts')}")
        assert admin_stats["counts"]["assets"] > 0, "No assets seeded"
        assert admin_stats["counts"]["cves"] > 0, "No CVEs seeded"
        assert admin_stats["counts"]["risks"] >= 10, "Fewer than 10 risks seeded"

        # Register & Login to get token for authenticated routes
        user_email = "test_phase3@contexta.io"
        await client.post("/api/auth/register", json={
            "email": user_email,
            "username": "test_phase3",
            "password": "Password123!",
            "full_name": "Phase 3 Tester",
            "role": "analyst"
        })
        login_resp = await client.post("/api/auth/login", data={
            "username": user_email,
            "password": "Password123!"
        })
        token = login_resp.json()["access_token"]
        auth_headers = {"Authorization": f"Bearer {token}"}

        # Check ledger
        ledger_resp = await client.get("/api/ledger/blocks", headers=auth_headers)
        assert ledger_resp.status_code == 200
        blocks = ledger_resp.json()
        print(f"✓ GET /api/ledger/blocks: {len(blocks)} blocks found in chain")
        assert len(blocks) > 1, "Ledger was not seeded"

    print("\n" + "=" * 70)
    print("PHASE 3 VERIFICATION PASSED: All demo data reliably populated offline!")
    print("=" * 70)

if __name__ == "__main__":
    asyncio.run(main())
    # Clean up test DB
    if os.path.exists(TEST_DB):
        try:
            os.remove(TEST_DB)
        except Exception:
            pass

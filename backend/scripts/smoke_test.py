"""
Contexta Backend - Comprehensive Smoke Test Script

Validates the full backend stack:
- Fresh database initialization (SQLite mode)
- User registration and OAuth2 login
- Calling EVERY GET endpoint
- Flow: Create Asset
- Flow: Create Incident
- Flow: Multi-Agent Incident Analysis
- Flow: Digital Twin Attack Simulation
- Flow: Playbook Execution
- Flow: Blockchain Ledger Verification
"""

import os
import sys
import asyncio
from datetime import datetime
from uuid import uuid4

# Ensure backend root is on sys.path
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

# Force SQLite mode for the smoke test
DB_FILE = os.path.join(BASE_DIR, "smoke_test.db")
if os.path.exists(DB_FILE):
    try:
        os.remove(DB_FILE)
    except Exception:
        pass

os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{DB_FILE.replace(os.sep, '/')}"
os.environ["DATABASE_SYNC_URL"] = f"sqlite:///{DB_FILE.replace(os.sep, '/')}"
os.environ["APP_ENV"] = "testing"
os.environ["DEBUG"] = "false"

import httpx
from app.main import app
from app.database import init_db, AsyncSessionLocal
from app.services.playbook_service import PlaybookService
from app.services.asset_service import AssetService
from app.services.seeder import DatabaseSeeder
from app.twin.engine import get_twin_engine
from app.ledger.chain import get_ledger, LedgerEventTypes
from app.auth.jwt import create_tokens_for_user
from app.auth.password import hash_password
from app.models.user import User, UserRole


class SmokeTestRunner:
    def __init__(self):
        self.results = []
        self.token = None
        self.headers = {}
        self.admin_headers = {}
        self.admin_user_id = None
        self.admin_email = None
        self.created_asset_id = None
        self.created_incident_id = None
        self.playbook_id = None

    def record(self, test_name: str, passed: bool, details: str = ""):
        status_str = "PASS" if passed else "FAIL"
        self.results.append((test_name, status_str, details))
        print(f"[{status_str}] {test_name}: {details}")

    async def setup(self):
        print("\n--- Initializing Fresh Database and Seed Data ---")
        await init_db()
        
        # Seed default playbooks and network
        async with AsyncSessionLocal() as db:
            ps = PlaybookService(db)
            playbooks = await ps.create_default_playbooks()
            if playbooks:
                self.playbook_id = str(playbooks[0].id)
            
            # Run initial seeder to ensure CVEs and assets exist
            seeder = DatabaseSeeder(db)
            await seeder.seed_assets()
            await seeder._create_fallback_cves()

            # Real admin user for /api/admin/* (tokens must map to an active DB user)
            admin_user = User(
                email=f"smoke-admin-{uuid4().hex[:6]}@contexta.io",
                username=f"smoke_admin_{uuid4().hex[:6]}",
                hashed_password=hash_password(uuid4().hex),
                full_name="Smoke Test Admin",
                role=UserRole.ADMIN,
                is_active=True,
            )
            db.add(admin_user)
            await db.commit()
            self.admin_user_id = str(admin_user.id)
            self.admin_email = admin_user.email

        # Initialize twin network
        twin = get_twin_engine()
        twin.initialize_sample_network()

        # Add genesis ledger block if empty
        ledger = get_ledger()
        if len(ledger.chain) == 0:
            ledger.create_genesis_block()

    async def run(self):
        await self.setup()

        # Transport for in-process ASGI requests
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            print("\n--- Testing Authentication Flow ---")
            # 1. Register User
            user_suffix = uuid4().hex[:6]
            user_email = f"analyst_{user_suffix}@contexta.io"
            username = f"analyst_{user_suffix}"
            reg_resp = await client.post("/api/auth/register", json={
                "email": user_email,
                "username": username,
                "password": "Password123!",
                "full_name": "SOC Analyst",
                "role": "analyst"
            })
            self.record("Register User (POST /api/auth/register)", reg_resp.status_code in (200, 201), f"Status {reg_resp.status_code}")

            # 2. Login User (OAuth2 password form: email in username)
            login_resp = await client.post("/api/auth/login", data={
                "username": user_email,
                "password": "Password123!"
            })
            login_ok = login_resp.status_code == 200 and "access_token" in login_resp.json()
            if login_ok:
                self.token = login_resp.json()["access_token"]
                self.headers = {"Authorization": f"Bearer {self.token}"}
                admin_tokens = create_tokens_for_user(
                    user_id=self.admin_user_id,
                    email=self.admin_email,
                    role="admin",
                )
                self.admin_headers = {"Authorization": f"Bearer {admin_tokens.access_token}"}
                self.record("Login User (POST /api/auth/login)", True, f"Token received")
            else:
                self.record("Login User (POST /api/auth/login)", False, f"Status {login_resp.status_code}")
                return

            print("\n--- Testing Core Action Flows ---")
            # 3. Create Asset Flow
            asset_resp = await client.post("/api/assets/", headers=self.headers, json={
                "name": "Production Kubernetes Worker 01",
                "hostname": "k8s-worker-01.prod.corp",
                "ip_address": "10.0.10.45",
                "asset_type": "server",
                "os": "Ubuntu 22.04 LTS",
                "software": ["Docker", "Kubernetes", "Containerd"],
                "exposure_level": "internal",
                "criticality": "core_backend",
                "business_unit": "Cloud Operations",
                "owner": "DevOps",
                "daily_revenue_impact": 20.0
            })
            if asset_resp.status_code in (200, 201):
                self.created_asset_id = asset_resp.json()["id"]
                self.record("Create Asset Flow (POST /api/assets/)", True, f"Created ID {self.created_asset_id}")
            else:
                self.record("Create Asset Flow (POST /api/assets/)", False, f"Status {asset_resp.status_code}")

            # 4. Create Incident Flow
            inc_resp = await client.post("/api/incidents/", headers=self.headers, json={
                "title": "Suspected Container Escape on Worker Node",
                "description": "Anomalous syscall activity observed on production k8s worker node.",
                "severity": "high",
                "affected_assets": [self.created_asset_id] if self.created_asset_id else []
            })
            if inc_resp.status_code in (200, 201):
                self.created_incident_id = inc_resp.json()["id"]
                self.record("Create Incident Flow (POST /api/incidents/)", True, f"Created ID {self.created_incident_id}")
            else:
                self.record("Create Incident Flow (POST /api/incidents/)", False, f"Status {inc_resp.status_code}: {inc_resp.text}")

            # 5. Multi-Agent Analysis Flow
            if self.created_incident_id:
                agent_resp = await client.post(
                    f"/api/agents/analyze/{self.created_incident_id}",
                    headers=self.headers
                )
                agent_ok = agent_resp.status_code == 200
                self.record("Multi-Agent Analysis Flow (POST /api/agents/analyze/{id})", agent_ok, f"Status {agent_resp.status_code}")
            else:
                self.record("Multi-Agent Analysis Flow", False, "Skipped due to missing incident")

            # 6. Twin Attack Simulation Flow
            twin_resp = await client.post("/api/twin/simulate-attack", headers=self.headers, json={
                "compromised_node": "web_server_1"
            })
            twin_ok = twin_resp.status_code == 200
            self.record("Digital Twin Simulation (POST /api/twin/simulate-attack)", twin_ok, f"Status {twin_resp.status_code}")

            # 7. Playbook Execution Flow
            if self.playbook_id and self.created_incident_id:
                pb_resp = await client.post(
                    f"/api/playbooks/{self.playbook_id}/execute?incident_id={self.created_incident_id}",
                    headers=self.headers,
                    json={}
                )
                pb_ok = pb_resp.status_code == 200
                self.record("Playbook Execution Flow (POST /api/playbooks/{id}/execute)", pb_ok, f"Status {pb_resp.status_code}")
            else:
                self.record("Playbook Execution Flow", False, "Skipped due to missing playbook or incident")

            # 8. Ledger Verification Flow
            ledger_resp = await client.get("/api/ledger/verify", headers=self.headers)
            ledger_ok = ledger_resp.status_code == 200
            self.record("Ledger Verification Flow (GET /api/ledger/verify)", ledger_ok, f"Status {ledger_resp.status_code}")

            print("\n--- Testing All System GET Endpoints ---")
            get_endpoints = [
                # Auth
                "/api/auth/me",
                # CVEs
                "/api/cves/",
                "/api/cves/public/recent",
                "/api/cves/public/stats",
                "/api/cves/trending",
                "/api/cves/stats/summary",
                # Risks
                "/api/risks/top10/public",
                "/api/risks/top10",
                "/api/risks/stats/summary",
                "/api/risks/",
                # Assets
                "/api/assets/",
                # Incidents
                "/api/incidents/",
                # Playbooks
                "/api/playbooks/",
                # Twin
                "/api/twin/stats",
                "/api/twin/export",
                "/api/twin/attack-paths/bfs?start_id=external_firewall&target_id=web_server_1",
                "/api/twin/attack-paths/dfs?start_id=external_firewall&target_id=web_server_1",
                "/api/twin/critical-paths",
                # Agents
                "/api/agents/status",
                "/api/agents/capabilities",
                # Ledger
                "/api/ledger/",
                "/api/ledger/blocks",
                "/api/ledger/verify",
                "/api/ledger/audit-trail",
                # Admin
                "/api/admin/health",
                "/api/admin/stats",
            ]

            # Dynamic item GET endpoints
            if self.created_asset_id:
                get_endpoints.extend([
                    f"/api/assets/{self.created_asset_id}",
                    f"/api/assets/{self.created_asset_id}/vulnerabilities",
                    f"/api/assets/{self.created_asset_id}/risks",
                ])

            if self.created_incident_id:
                get_endpoints.extend([
                    f"/api/incidents/{self.created_incident_id}",
                    f"/api/incidents/{self.created_incident_id}/timeline",
                ])

            if self.playbook_id:
                get_endpoints.append(f"/api/playbooks/{self.playbook_id}")

            for endpoint in get_endpoints:
                req_headers = (
                    self.admin_headers
                    if endpoint.startswith("/api/admin/")
                    else self.headers
                )
                resp = await client.get(endpoint, headers=req_headers)
                ok = resp.status_code in (200, 201)
                self.record(f"GET {endpoint}", ok, f"Status {resp.status_code}")

    def print_summary(self) -> bool:
        print("\n" + "=" * 80)
        print(f"{'SMOKE TEST RESULTS SUMMARY':^80}")
        print("=" * 80)
        print(f"{'Test / Endpoint':<55} | {'Status':<8} | {'Details'}")
        print("-" * 80)
        all_passed = True
        for name, status, details in self.results:
            if status != "PASS":
                all_passed = False
            print(f"{name:<55} | {status:<8} | {details}")
        print("=" * 80)
        if all_passed:
            print(f"{'OVERALL RESULT: ALL TESTS PASSED (PASS)':^80}")
        else:
            print(f"{'OVERALL RESULT: SOME TESTS FAILED (FAIL)':^80}")
        print("=" * 80 + "\n")
        return all_passed


if __name__ == "__main__":
    runner = SmokeTestRunner()
    success = asyncio.run(runner.run())
    passed = runner.print_summary()
    sys.exit(0 if passed else 1)

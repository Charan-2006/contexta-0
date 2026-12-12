# CONTEXTA — Feature-by-Feature Functional & Frontend UX Audit

> **Audit Scope:** Phase 2 (Feature-by-Feature End-to-End Trace) & Phase 7 (Frontend Component & User Interaction Audit)  
> **Repository:** `D:\Projects\Contexta`  
> **Audit Date:** 2026-12-12  
> **Rule:** Every feature is classified strictly by its verified end-to-end execution path (`UI → API Request → Backend Route → Service/Engine → DB/External Service → Response → UI Rendering`), not by UI presence or HTTP 200 status codes.

---

## 1. Counting Methodology & Classification Criteria

To avoid score inflation, distinct user-facing and backend capabilities are decomposed into **30 non-overlapping platform features**:
- **A. FULLY IMPLEMENTED:** Working UI, valid API contract, real backend business logic, persistent DB or verified computational engine, and observed execution.
- **B. PARTIALLY IMPLEMENTED:** Real code/persistence exists for part of the path, but critical links are volatile (in-memory), buggy, unauthenticated, unrouted in the UI, or rely on static fallbacks.
- **C. MOCKED / SIMULATED:** Displays hardcoded arrays, random numbers (`Math.random()` / `rnd()`), deterministic templates, or `asyncio.sleep` simulations instead of genuine data processing, ML, or external integrations.
- **D. UI ONLY:** Interactive frontend controls exist without any backend endpoint or persistence.
- **E. BROKEN:** Execution raises HTTP `500`, `422` contract mismatches, Python `AttributeError`/`ImportError`/`TypeError`, or silent catch-block failures.
- **F. NOT IMPLEMENTED:** Documented, configured, or claimed in UI cards/README/`DEPLOYMENT.md` without an executable runtime implementation.

### Implementation Reality Summary (30 Features)

| Category | Count | Percentage |
|---|---:|---:|
| **A. Fully Implemented** | 4 | **13.3%** |
| **B. Partially Implemented** | 10 | **33.3%** |
| **C. Mocked / Simulated** | 7 | **23.3%** |
| **D. UI Only** | 1 | **3.3%** |
| **E. Broken** | 5 | **16.7%** |
| **F. Not Implemented** | 3 | **10.0%** |
| **Total Features Audited** | **30** | **100.0%** |

---

## 2. Master Feature Implementation Matrix

| # | Feature | UI | Backend | Database | Real Logic | Tested | Status |
|---|---|---|---|---|---|---|---|
| 1 | User Authentication (Login / Register / Profile / Refresh) | Yes (`login/page.tsx`) | Yes (`routes/auth.py`) | Yes (`users` table: 2 rows) | Yes (bcrypt + JWT) | Yes (`ASGI` `200`, `smoke_test`) | **A. FULLY IMPLEMENTED** |
| 2 | Asset Inventory CRUD & Search/Filter | Yes (`AssetsView.tsx`) | Yes (`routes/assets.py`, `asset_service.py`) | Yes (`assets` table: 15 rows) | Yes | Yes (`smoke_test`) | **A. FULLY IMPLEMENTED** |
| 3 | Incident Creation, Listing & Filtering | Yes (`AlertsView.tsx`) | Yes (`routes/incidents.py`, `incident_service.py`) | Yes (`incidents` table: 4→5 rows) | Yes | Yes (`ASGI` `201` + restart persist) | **A. FULLY IMPLEMENTED** |
| 4 | CVE Catalog Display & Local Threat Feed API | Yes (`ContexaSOC.jsx`) | Yes (`routes/cves.py`, `cve_service.py`) | Yes (`cves` table: 50 rows) | Yes | Yes (`smoke_test`) | **A. FULLY IMPLEMENTED** |
| 5 | BWVS Risk Scoring & Risk Dashboard | Flawed (`x10` bug in `RisksView.tsx`, static `ContexaSOC.jsx` BWVS tab) | Yes (`bwvs.py`, `ranking.py`, `routes/risks.py`) | Yes (`risks`: 150, `risk_scores`: 153) | Backend only (AI factor broken) | Backend `pytest` (`test_bwvs.py`), `ASGI` | **B. PARTIALLY IMPLEMENTED** |
| 6 | External Threat Feed Ingestion (NVD / CISA KEV / Exploit-DB) | None | Partial (`cve_collector.py`) | Writes to `cves` | Live NVD/CISA code; `sample_cves.json` fallback | Offline `BLOCKED` (network sandbox) | **B. PARTIALLY IMPLEMENTED** |
| 7 | Digital Twin Attack Simulator (`AttackSimulator.tsx`) | Partial (`AttackSimulator.tsx`) | Yes (`routes/twin.py`, `twin/engine.py`) | No (in-memory NetworkX; JSON missing) | Yes (`NetworkX` BFS/paths) | `ASGI` (`200` on query-param simulate & simulate-attack) | **B. PARTIALLY IMPLEMENTED** |
| 8 | Cryptographic Audit Ledger | Yes (`LedgerView.tsx`) | Yes (`routes/ledger.py`, `ledger/chain.py`) | Disconnected (`ledger_blocks`: 0 rows; routes use RAM) | Yes (SHA-256 chain) | `pytest` (`test_ledger.py`), `ASGI` (lost on restart) | **B. PARTIALLY IMPLEMENTED** |
| 9 | 5-Agent Incident Orchestrator Backend | Broken UI expectations (`AlertsView.tsx`, `RisksView.tsx`) | Partial (`agents/*.py`, `orchestrator.py`) | Never saved (`incident_analyses`: 0 rows) | Parallel LLM prompts only; consensus broken (`0/5` reporting) | `ASGI` `200` (deterministic fallback + consensus `score: 0.0`) | **B. PARTIALLY IMPLEMENTED** |
| 10 | Incident Timeline View | Buggy (`IncidentTimeline.tsx` double `/api/api`) | Yes (`GET /incidents/{id}/timeline`) | Yes (`incidents.timeline` JSON) | Partial (falls back to mock CrowdStrike array) | Code trace | **B. PARTIALLY IMPLEMENTED** |
| 11 | Risk Heatmap & Top-10 Analytics | Orphaned (`RiskHeatmap.tsx` unrouted in `ContexaSOC.jsx`) | Yes (`GET /risks/top10*`) | Yes (`risks`) | Yes (backend ranking) | `smoke_test` | **B. PARTIALLY IMPLEMENTED** |
| 12 | Role-Based Access Control (RBAC) | Partial (auth context) | Incomplete (`require_role` rarely used; `admin.py` open) | Yes (`users.role`) | Partial (`get_current_user_optional` bypasses auth) | `ASGI` (`/admin/stats` `200` unauth) | **B. PARTIALLY IMPLEMENTED** |
| 13 | Admin Health, Stats & DB Reseed | None | Yes (`routes/admin.py`) | Yes (all SQLite tables) | Partial (unauthenticated; Redis cache stub) | `ASGI` (`200` unauth) | **B. PARTIALLY IMPLEMENTED** |
| 14 | Alembic Migrations & Production DB Readiness | N/A | Partial (`migrations/`) | SQLite active (`alembic_version`: 0) | Creates via `create_all` in dev | DB inspection | **B. PARTIALLY IMPLEMENTED** |
| 15 | SOC "DISCUSS" Multi-Agent Collaboration Modal | Yes (`ContexaSOC.jsx`, `IncidentAnalysisPanel.tsx`) | Fake `/analyze/demo` (`routes/agents.py`) | None | No (1 prompt or MD5 templates) | `ASGI` `200` (`generated_by=built-in`) | **C. MOCKED / SIMULATED** |
| 16 | ML Threat Classification Inference (`POST /api/ml/predict`) | Disconnected (`ContexaSOC.jsx` uses `rnd()`) | Hardcoded `if/elif/else` (`api/__init__.py`) | None | No (static thresholds) | `ASGI` `200` (`DDoS`, `0.984`) | **C. MOCKED / SIMULATED** |
| 17 | ML Model Health & Sentinel AI Ensemble Metrics | Static cards + `Math.random()` (`ContexaSOC.jsx`) | Hardcoded JSON (`GET /api/ml/health`) | None | No | `ASGI` `200` | **C. MOCKED / SIMULATED** |
| 18 | Live Threat Feed, MTTD & Agent Telemetry Stream | Fake `4s` interval + `"1.4s"` MTTD (`ContexaSOC.jsx`) | None / broken `log_generator` job | `security_logs`: 0 rows | No | Static audit + DB inspect | **C. MOCKED / SIMULATED** |
| 19 | Digital Twin Dashboard Canvas (`ContexaSOC.jsx`) | Hardcoded SVG topology (`ContexaSOC.jsx`) | Not called by tab | None | No | Code trace | **C. MOCKED / SIMULATED** |
| 20 | Automated Playbook Step Execution Actions | Triggered in UI (`422` broken) | `asyncio.sleep` + simulated dicts (`playbook_service.py`, `playbooks/engine.py`) | `playbooks`: 4 rows, `playbook_executions`: 0 | No real firewall/EDR/IAM calls | Code trace | **C. MOCKED / SIMULATED** |
| 21 | Executive View, Compliance Reports & Asset Risk Badge | Static UI (`ExecutiveView.tsx`, `ReportsView.tsx`, `AssetRiskBadge.tsx`) | None | None | Hash/hardcoded data only; fake `alert()` export | Code trace | **C. MOCKED / SIMULATED** |
| 22 | Platform Settings & Integrations Page | Yes (`SettingsView.tsx`) | None | None | Fake `setTimeout` save only | Code trace | **D. UI ONLY** |
| 23 | Risk Status Update Workflow | Not surfaced cleanly | `routes/risks.py:216` vs `risk_service.py:507` | `risks.status` | TypeError + status enum mismatch | `ASGI` `500 TypeError` | **E. BROKEN** |
| 24 | Playbook Execution Trigger (UI) & Execution Cancel | Broken (`ActionsView.tsx`, `RisksView.tsx`, `ContexaSOC.jsx`) | `routes/playbooks.py:92, 202` | `playbook_executions` | Missing `incident_id` (`422`), fake alert mask, missing `cancel_execution` (`500`) | `ASGI` `500 AttributeError` (`/cancel`) | **E. BROKEN** |
| 25 | Incident Close / Resolution Workflow | `AlertsView.tsx:138` | `routes/incidents.py:218-221` | `incidents` | Body `{resolution}` vs required query param `resolution_notes` (`422`) | Code contract verification | **E. BROKEN** |
| 26 | Dashboard Attack Simulation Panel (`SimulationPanel.tsx`) | `SimulationPanel.tsx:93-100` | `routes/twin.py:295` | None | Sends JSON body to query-param route (`422`) + double `/api/api` | `ASGI` `422` | **E. BROKEN** |
| 27 | Background Scheduler & AI Risk Relevance Scoring | None | `workers/scheduler.py`, `gemini_service.py:242` | Partial | `ImportError` (`SIEMLogGenerator`), `TypeError`/`AttributeError` twin sync, no-op risk job, `calculate_relevance_score` returns `None` | Code trace | **E. BROKEN** |
| 28 | Production ML Pipeline (Autoencoder, LSTM, Isolation Forest, XGBoost, UEBA, Ensemble) | Fake UI cards (`ContexaSOC.jsx:1235-1238`) | Disconnected script (`backend/ml/threat_detection_ml.py`) | None | 0 artifacts, 0 ML deps in `requirements.txt`/`.venv` | File & `pip list` verification | **F. NOT IMPLEMENTED** |
| 29 | Real-Time SIEM Log Ingestion & Log Search API | None (no `/api/logs`) | Missing router in `api/__init__.py` | `security_logs` empty (`0` rows) | No | File & DB inspection | **F. NOT IMPLEMENTED** |
| 30 | API Rate Limiting, Token Revocation & Linting | Unconfigured ESLint (`npm run lint` exit 1) | Config flag only (`rate_limit_per_minute`) | None | Zero rate-limit middleware or JWT blocklist | Runtime `npm run lint` + code search | **F. NOT IMPLEMENTED** |

---

## 3. Detailed Feature-by-Feature End-to-End Traces (Phase 2)

### Feature 1: User Authentication (`login/page.tsx`, `AuthContext.tsx` → `/api/auth/*`)
- **UI → API → Backend → DB → UI:** `frontend/app/login/page.tsx` calls `authApi.login` / `authApi.register` in `frontend/lib/api/index.ts`, which sends requests via `apiClient` (`frontend/lib/api/client.ts:11-53`) to `POST /api/auth/login` and `POST /api/auth/register` (`backend/app/api/routes/auth.py:34,96`). Passwords are hashed/verified with `bcrypt` (`backend/app/auth/password.py`) against the `users` table (`backend/app/models/user.py`). Tokens are returned as JSON and stored in browser `localStorage` (`client.ts:50-52`).
- **Evidence & Testing:** Observed `users` table (`2` rows: `demo-user@contexta.io`, `admin@contexta.io`), `POST /api/auth/login` returned HTTP `200` with JWT access/refresh tokens in ASGI test, and `smoke_test.py` passed auth checks.
- **Classification:** **A. FULLY IMPLEMENTED** (Note: token revocation on `/logout`, CSRF protection, and `localStorage` XSS risk are security findings in `CONTEXTA_SECURITY_AUDIT.md`).

### Feature 2: Asset Inventory CRUD (`AssetsView.tsx` → `/api/assets/*`)
- **UI → API → Backend → DB → UI:** `frontend/components/AssetsView.tsx` renders search/filter/create/edit/delete UI backed by `assetsApi` → `backend/app/api/routes/assets.py` → `AssetService` (`backend/app/services/asset_service.py`) → SQLite `assets` table (`15` seeded rows).
- **Real Data / External Services:** Real SQLite CRUD persistence. No external CMDB/discovery scanner connected.
- **Classification:** **A. FULLY IMPLEMENTED**.

### Feature 3: Incident Creation & Listing (`AlertsView.tsx` → `GET/POST /api/incidents/`)
- **UI → API → Backend → DB → UI:** `frontend/components/AlertsView.tsx` fetches `incidentsApi.list()` (`GET /api/incidents/`) and submits `incidentsApi.create()` (`POST /api/incidents/`) → `backend/app/api/routes/incidents.py` → `IncidentService` (`backend/app/services/incident_service.py`) → SQLite `incidents` table (`4` seeded rows) and `LedgerService` (`ledger_blocks` SQLite table).
- **Testing:** ASGI test confirmed `POST /api/incidents/` returned HTTP `201`, persisted across full FastAPI app shutdown/restart (`INCIDENTS_AFTER_RESTART: True count= 5`).
- **Classification:** **A. FULLY IMPLEMENTED**.

### Feature 4: CVE Catalog Display & Public Feed (`ContexaSOC.jsx` → `/api/cves/public/*`)
- **UI → API → Backend → DB → UI:** `frontend/components/ContexaSOC.jsx:822-825` calls `GET /api/cves/public/recent?limit=50` and `GET /api/cves/public/stats` → `backend/app/api/routes/cves.py` → `CVEService` → SQLite `cves` table (`50` seeded CVEs from `backend/app/data/sample_cves.json`).
- **Classification:** **A. FULLY IMPLEMENTED**.

### Feature 5: BWVS Risk Scoring & Risk Dashboard (`bwvs.py`, `RisksView.tsx`, `ContexaSOC.jsx`)
- **Execution Trace:** Backend `BWVSCalculator` (`backend/app/risk_engine/bwvs.py:225-286`) computes `final_bwvs` (`0–100`) using asset criticality, exposure, CVSS, exploit/KEV status, freshness decay (`utils/helpers.py:36-70`), and AI relevance. `risks` (`150` rows) and `risk_scores` (`153` rows) persist in SQLite.
- **Defects Breaking End-to-End Fidelity:**
  1. `frontend/components/RisksView.tsx:86` multiplies `r.bwvs_score` (already `0–100`, e.g., `average_bwvs: 87.4`) by `10`, displaying `874/100`.
  2. `backend/app/services/risk_service.py:123` calls `gemini_service.calculate_relevance_score()`, which builds a prompt in `backend/app/services/gemini_service.py:242-296` and never invokes `_generate_content()` or returns a value (returns `None` when `GEMINI_API_KEY` is present -> `AttributeError` caught -> hardcoded `50`).
  3. `frontend/components/ContexaSOC.jsx:1260-1324` (`BWVS` tab) ignores `/api/risks` BWVS component breakdowns and uses local/randomized scores (`AssetRiskBadge` / synthetic formulas).
- **Classification:** **B. PARTIALLY IMPLEMENTED**.

### Feature 6: External Threat Feed Ingestion (`cve_collector.py`, `seeder.py`)
- **Execution Trace:** `backend/app/ingestion/cve_collector.py` implements `httpx` fetchers for NVD and CISA KEV feeds. However, `seeder.py` defaults to `backend/app/data/sample_cves.json`, skips Gemini enrichment (`_get_default_enrichment`), and maps unmatched CVEs to random critical assets (`random.sample`). Live external network sync is **BLOCKED** in sandbox and unverified against live NVD APIs.
- **Classification:** **B. PARTIALLY IMPLEMENTED**.

### Feature 7: Digital Twin Attack Simulator (`AttackSimulator.tsx` → `/api/twin/*` → `twin/engine.py`)
- **Execution Trace:** `AttackSimulator.tsx` calls `twinApi` (`frontend/lib/api/index.ts:721-778`) → `POST /api/twin/simulate?attack_type=...&entry_point=...` (`backend/app/api/routes/twin.py:295`) and `POST /api/twin/simulate-attack` (`twin.py:607`) → `DigitalTwinEngine` (`backend/app/twin/engine.py`) using `NetworkX` BFS shortest paths (`attack-paths/bfs`), blast radius calculation, and lateral movement simulation.
- **Gaps:** `backend/data/network_topology.json` does not exist on disk; engine initializes an in-memory 18-node, 49-edge sample topology (`steps/228/output.txt:415`) that does not persist across restarts (`nodes: 0, edges: 0` on `/health/detailed` until initialized). Endpoints use `get_current_user_optional` auth bypass.
- **Classification:** **B. PARTIALLY IMPLEMENTED**.

### Feature 8: Cryptographic Audit Ledger (`LedgerView.tsx` → `/api/ledger/*` vs `LedgerService`)
- **Execution Trace:** `LedgerView.tsx` calls `ledgerApi` (`frontend/lib/api/index.ts:822-856`) → `backend/app/api/routes/ledger.py` → `get_ledger()` in-memory `BlockchainLedger` (`backend/app/ledger/chain.py`). Meanwhile `LedgerService` (`backend/app/services/ledger_service.py`) writes to SQLite `ledger_blocks` only for `IncidentService.create_incident` and is never queried by `/api/ledger/*`.
- **Testing Proof:** In the ASGI persistence test (`steps/228/output.txt:470, 610`), `/api/ledger/blocks` returned `4` blocks before restart and `2` blocks after restart (new genesis + 1 login block). `backend/contexta.db` contains `0` rows in `ledger_blocks`.
- **Classification:** **B. PARTIALLY IMPLEMENTED**.

### Feature 9: 5-Agent Incident Orchestrator Backend (`agents/*.py`, `orchestrator.py` → `/api/agents/analyze/{id}`)
- **Execution Trace:** `POST /api/agents/analyze/{incident_id}` invokes `AgentOrchestrator.full_analysis()` (`orchestrator.py:53`), which executes 5 independent `asyncio.gather` calls (`orchestrator.py:86`) without passing outputs from Analyst → Intel → Forensics → Business → Response or invoking tools.
- **Critical Defects Verified in ASGI Test (`steps/228/output.txt:372-373`):**
  1. `GEMINI_API_KEY` is empty in `.env`/`backend/.env`, so all 5 agents return `deterministic_fallback (GEMINI_API_KEY not configured)`.
  2. `BaseAgent._format_result()` (`agents/base.py:108-115`) returns `"analysis_result"` and `"confidence_score"`, whereas `orchestrator.py:200, 210, 332-455` reads `"analysis"` and `"confidence"`. Consensus therefore outputs `agents_reporting: 0, total_agents: 5, score: 0.0, key_findings: [], prioritized_recommendations: []`.
  3. `GeminiService.generate_consensus_report()` (`gemini_service.py:832`) is never called anywhere; `incident_analyses` table has `0` rows because `/agents/analyze/{id}` never saves results to DB.
  4. `RisksView.tsx:135` passes `risk.id` instead of an `incident_id` (triggering 404 → fallback fake messages); `AlertsView.tsx:173` and `RisksView.tsx:149` render `res.consensus_report` as a string even though the backend returns a JSON dictionary.
- **Classification:** **B. PARTIALLY IMPLEMENTED**.

### Feature 10: Incident Timeline View (`IncidentTimeline.tsx` → `/api/incidents/{id}/timeline`)
- **Execution Trace:** Backend stores initial event in `incidents.timeline` JSON column on incident creation. Frontend `IncidentTimeline.tsx:39-44, 53` builds `NEXT_PUBLIC_API_URL + /api/incidents/${incidentId}/timeline`. Because `frontend/.env.example` / `client.ts:12` sets `NEXT_PUBLIC_API_URL` ending with `/api`, this hits `/api/api/incidents/.../timeline` (404), and `ContexaSOC.jsx:1252` also passes `"demo-incident"`, triggering the hardcoded CrowdStrike fallback (`IncidentTimeline.tsx:65-80`).
- **Classification:** **B. PARTIALLY IMPLEMENTED**.

### Feature 11: Risk Heatmap & Top-10 Visualization (`RiskHeatmap.tsx` → `/api/risks/top10*`)
- **Execution Trace:** `/api/risks/top10` and `/api/risks/top10/public` query real ranked risks from SQLite. However, `RiskHeatmap.tsx` (along with 11 other modular dashboard components under `frontend/components/`) is never rendered by the active routed UI (`ContexaSOC.jsx` / `app/page.tsx`).
- **Classification:** **B. PARTIALLY IMPLEMENTED**.

### Feature 12: Role-Based Access Control (RBAC)
- **Execution Trace:** `UserRole` (`ADMIN`, `ANALYST`, `VIEWER`) and `require_role` exist (`auth/jwt.py:216`). Only `POST /api/ledger/reset` (`ledger.py:244`) enforces `require_role([UserRole.ADMIN])`. `admin.py` routes have zero authentication, `get_current_user_optional` (`jwt.py:300-331`) returns a synthetic `demo-user` (`analyst` role) when tokens are missing or invalid, and destructive asset/incident/playbook endpoints only check `get_current_active_user`.
- **Classification:** **B. PARTIALLY IMPLEMENTED**.

### Feature 13: Admin Health, Stats & Database Reseed (`routes/admin.py`)
- **Execution Trace:** `GET /api/admin/stats`, `GET /api/admin/health`, `POST /api/admin/reseed`, and `POST /api/admin/clear-cache` work against SQLite (tested unauthenticated HTTP `200` on `/api/admin/stats` in ASGI run). Lacks authentication entirely (`Depends` only injects `db`), `/clear-cache` ignores missing Redis, and no Admin UI exists.
- **Classification:** **B. PARTIALLY IMPLEMENTED**.

### Feature 14: Alembic Migrations & Production DB Setup
- **Execution Trace:** `backend/migrations/versions/2bf50e8453c6_initial_schema.py` exists, and `docker-compose.yml` configures PostgreSQL + Redis. However, local `backend/contexta.db` shows `alembic_version: 0` rows because `main.py:36-40` runs `Base.metadata.create_all` in non-production mode (`ENVIRONMENT`/`DEBUG`).
- **Classification:** **B. PARTIALLY IMPLEMENTED**.

### Feature 15: SOC "DISCUSS" Modal (`ContexaSOC.jsx`, `IncidentAnalysisPanel.tsx` → `/api/agents/analyze/demo`)
- **Execution Trace:** Clicking `DISCUSS` in `ContexaSOC.jsx:799` or triggering `IncidentAnalysisPanel.tsx:125` calls `POST /api/agents/analyze/demo`. In `routes/agents.py:512-548`, if Gemini is unavailable (current state), it calls `generate_local_discussion()`, an MD5-seeded template string formatter (`ATTACK_KNOWLEDGE`/`GENERIC_KNOWLEDGE`); when Gemini is configured, it makes **one single Gemini call** (`generate_agent_discussion`) roleplaying all 5 agents, never invoking `AgentOrchestrator`.
- **Classification:** **C. MOCKED / SIMULATED**.

### Features 16 & 17: ML Threat Classification & ML Health / Sentinel AI (`POST /api/ml/predict`, `GET /api/ml/health`, `ContexaSOC.jsx`)
- **Execution Trace:** Covered in depth in [`docs/CONTEXTA_ML_MODEL_AUDIT.md`](file:///d:/Projects/Contexta/docs/CONTEXTA_ML_MODEL_AUDIT.md). Both backend `/api/ml/*` endpoints return hardcoded rules (`syn_flag_cnt > 100` → `DDoS` `0.984`) and static accuracy payloads, while `ContexaSOC.jsx:1200-1246` displays 4 nonexistent models (`Autoencoder`, `LSTM (seq-60)`, `Isolation Forest`, `XGBoost`) with `rnd()` table scores and `Math.random()` jitter (`ContexaSOC.jsx:919-948`).
- **Classification:** **C. MOCKED / SIMULATED**.

### Features 18, 19, 20, 21: Other Mocked / Simulated Flows
- **F18 — Live Threat Stream & Counters (`ContexaSOC.jsx:952, 1106-1107`):** 4-second `setInterval` generates synthetic `AGENT` logs from a static array; `MTTD` is hardcoded `"1.4s"`; `IPs BLOCKED` derives from a frontend filter count rather than firewall state.
- **F19 — Digital Twin Tab (`ContexaSOC.jsx`):** Renders static hardcoded SVG network nodes/edges rather than calling `/api/twin/*`.
- **F20 — Automated Playbook Step Actions (`playbook_service.py:218-323`, `playbooks/engine.py`):** Steps execute `await asyncio.sleep(0.1..2.0)` and return simulated dictionaries with zero integration to firewalls, EDR, SIEM, SMTP, or IAM.
- **F21 — Executive View, Reports & Risk Badge (`ExecutiveView.tsx:35-66`, `ReportsView.tsx:42-116`, `AssetRiskBadge.tsx:48-49`):** `ExecutiveView` and `ReportsView` are 100% static demo arrays with `alert("Report generation compiled. Ledger export ready.")`; `AssetRiskBadge` hashes `assetId.charCodeAt(0)` into `20..94`.
- **Classification:** **C. MOCKED / SIMULATED**.

### Feature 22: Platform Settings & Integrations (`SettingsView.tsx`)
- **Execution Trace:** `frontend/components/SettingsView.tsx:78-83` uses `setTimeout` (`saveStatus` `"saving"` → `"saved"`) with local React state only. Zero `/api/settings` backend endpoints exist.
- **Classification:** **D. UI ONLY**.

### Features 23–27: Broken Features (`E. BROKEN`)
- **F23 — Risk Status Update (`PUT /api/risks/{id}/status`):** Tested live in ASGI run (`steps/228/output.txt:409-411`): HTTP `500 Internal Server Error` (`TypeError: RiskService.update_risk_status() got an unexpected keyword argument 'updated_by'`). Route `risks.py:208-220` also validates `["open","mitigated","accepted","transferred"]`, mismatching `RiskStatus` enum (`active`, `investigating`, `mitigating`, `resolved`, `accepted`).
- **F24 — Playbook Execution Trigger (UI) & Cancellation:** Every UI caller (`ActionsView.tsx:85`, `RisksView.tsx:192`, `ContexaSOC.jsx:1538`) omits required query param `incident_id` and sends a JSON body via `playbooksApi.execute()` (`lib/api/index.ts:705-714`) to `routes/playbooks.py:92-95` (`incident_id: str` required query param), causing `422`. `ContexaSOC.jsx:1540-1542` masks this failure with `alert("Execution triggered...")`. Additionally, `POST /api/playbooks/executions/{id}/cancel` (`playbooks.py:202`) crashed with HTTP `500 AttributeError: 'PlaybookService' object has no attribute 'cancel_execution'` (`steps/228/output.txt:412-414`).
- **F25 — Incident Close (`AlertsView.tsx:138` → `POST /api/incidents/{id}/close`):** `incidentsApi.close()` (`lib/api/index.ts:675-680`) sends JSON body `{resolution}`, whereas `routes/incidents.py:218-221` expects required query param `resolution_notes: str` → `422 Unprocessable Entity`.
- **F26 — Dashboard `SimulationPanel.tsx`:** Sends JSON body to `POST /api/twin/simulate` (`SimulationPanel.tsx:93-101`), tested in ASGI run (`steps/228/output.txt:425-426`) returning HTTP `422 Unprocessable Entity` (and suffers double `/api/api` pathing when `NEXT_PUBLIC_API_URL` includes `/api`).
- **F27 — Background Scheduler & AI Risk Relevance (`workers/scheduler.py`, `gemini_service.py:242-296`):** `generate_logs_job` (`scheduler.py:170`) imports non-existent `SIEMLogGenerator` (actual class is `FakeLogGenerator` in `log_generator.py`); `recalculate_risks_job` (`scheduler.py:147`) is an empty no-op stub; `sync_digital_twin_job` (`scheduler.py:217-239`) passes invalid `limit=1000` kwarg and reads non-existent `asset.network_zone`; `gemini_service.calculate_relevance_score()` never calls Gemini and returns `None`.

### Features 28–30: Not Implemented (`F. NOT IMPLEMENTED`)
- **F28 — Production ML Pipeline (5 Models):** Detailed in [`docs/CONTEXTA_ML_MODEL_AUDIT.md`](file:///d:/Projects/Contexta/docs/CONTEXTA_ML_MODEL_AUDIT.md).
- **F29 — Real-Time SIEM Log Ingestion & Search API:** `SecurityLog` model exists (`0` rows in `contexta.db`), zero `/api/logs` endpoints exist in `api/__init__.py`.
- **F30 — Rate Limiting, Token Revocation & ESLint Tooling:** `rate_limit_per_minute = 100` in `config.py:79` and Redis rate-limiting claims in `DEPLOYMENT.md:181` have zero implementation; `/logout` does not revoke JWTs; `npm run lint` fails interactively (`exit 1`, ESLint unconfigured).

---

## 4. Phase 7: Frontend Component & UX Inventory Audit

### 4.1 Routing & Orphaned Component Architecture
Next.js App Router mounts only **3 routes**:
- `/` (`frontend/app/page.tsx`) → renders monolithic `ContexaSOC.jsx` (`1,682` lines; excludes TypeScript checking because `tsconfig.json` compiles `.jsx` without `checkJs` and ESLint is unconfigured).
- `/login` (`frontend/app/login/page.tsx`) → functional login/register screen.
- `/incident-analysis` (`frontend/app/incident-analysis/page.tsx`) → standalone wrapper around `IncidentAnalysisPanel` + `IncidentTimeline`.

**12+ Modular Components Are Unused/Orphaned:** `Dashboard.tsx`, `Sidebar.tsx`, `TopNavBar.tsx`, `AlertFeed.tsx`, `DepartmentHeatmap.tsx`, `KPICards.tsx`, `RealTimeRisk.tsx`, `RecommendedActions.tsx`, `RiskHeatmap.tsx`, `RiskTrendChart.tsx`, `ThreatInsights.tsx`, `TopRisksTable.tsx`, `VulnerabilityChart.tsx` sit outside the active `/` route (`ContexaSOC.jsx` embeds custom inline/tab views instead).

### 4.2 Component-by-Component Verification

| Component | Backend Connected? | Live Working Controls | Broken / Fake / Static Controls |
|---|---|---|---|
| `ContexaSOC.jsx` (1,682 lines) | Partial (`/cves/public/*`, `/ml/health`, `/agents/analyze/demo`, `/playbooks/*`) | CVE tab fetch, theme toggle, modal open, `DISCUSS` modal (`/analyze/demo`) | `4s` fake log `setInterval`; `MTTD="1.4s"`; `IPs BLOCKED` fake filter; 4 unimplemented ML model cards + `rnd()` scores + `Math.random()` drift; hardcoded Digital Twin SVG; static BWVS tab; playbook Execute swallows `422` & alerts fake success |
| `AssetsView.tsx` (692 lines) | Yes (`/api/assets/*`) | Search, filter, create asset, edit asset, delete asset, detail view | Asset vulnerability/risk sub-tabs depend on seeded CVE matches |
| `AlertsView.tsx` (564 lines) | Partial (`/api/incidents/*`, `/agents/analyze/*`) | Incident list, filter, create incident | Resolve button fails `422` (`resolution` body vs `resolution_notes` query); Analyze button expects `consensus_report` string & falls back to fake text on error |
| `RisksView.tsx` (537 lines) | Partial (`/api/risks/*`) | List & filter risks | `bwvs_score * 10` renders `874/100`; `DISCUSS` passes `risk.id` to `/agents/analyze/{incident_id}` (`404` → fake text); `PLAYBOOK` accesses `PLAYBOOKS[0]` (`undefined` on `Record<string, Playbook>`); `Mitigate` fails `422` (no `incident_id`) |
| `ActionsView.tsx` (268 lines) | Partial (`/api/playbooks/*`) | List 4 DB playbooks | `DISPATCH` button fails `422` (missing `incident_id` query param) |
| `AttackSimulator.tsx` (345 lines) | Yes (`/api/twin/simulate`, `/simulate-attack`, `/blast-radius`) | Entry node selector, query-param simulation, blast radius display | Operates on volatile in-memory 18-node sample topology (never DB assets) |
| `SimulationPanel.tsx` (250 lines) | Broken (`/api/api/twin/simulate`) | Fallback demo UI | Sends JSON body instead of query params (`422`) + double `/api/api` URL |
| `LedgerView.tsx` (268 lines) | Yes (`/api/ledger/*`) | Blocks table, chain integrity verify badge | Reads in-memory ledger that resets on backend restart (ignores DB `ledger_blocks`) |
| `IncidentAnalysisPanel.tsx` (380 lines) | Mocked endpoint (`/agents/analyze/demo`) | Renders 5-agent tabs via `/analyze/demo` | Calls demo roleplay/template route; vulnerable to double `/api/api` if env lacks `/api` handling |
| `IncidentTimeline.tsx` (212 lines) | Broken URL (`/api/api/incidents/.../timeline`) | Renders expandable timeline | Double `/api/api` + `"demo-incident"` triggers hardcoded CrowdStrike fallback |
| `ReportsView.tsx` (446 lines) | **No** | Static charts (Recharts) | Hardcoded compliance/spending/incident metrics; Export button shows `alert()` |
| `ExecutiveView.tsx` (274 lines) | **No** | Quarter switcher on static arrays | Hardcoded `$2.4M` risk reduction, ROI, MTTD/MTTR, compliance cards |
| `SettingsView.tsx` (316 lines) | **No** | Form state toggles | `handleSave` uses `setTimeout` (`3000ms`), zero persistence |
| `AssetRiskBadge.tsx` (78 lines) | **No** | Renders colored badge | Computes fake score `20 + (sum(charCodeAt) % 75)` |
| `login/page.tsx` (158 lines) | Yes (`/api/auth/login`, `/register`) | Login, register, demo credential fill, redirect | Stores JWT in `localStorage` |

### 4.3 API Prefix & Client Discrepancies
- `README.md` and `backend/scripts/mock_server.py` document `/api/v1/*`, whereas `backend/app/main.py:156` mounts `api_router` at `/api`.
- `frontend/lib/api/client.ts:12` defaults `BASE_URL` to `http://localhost:8000/api`, causing components that manually prepend `/api/` (`SimulationPanel.tsx:93`, `IncidentTimeline.tsx:53`) to emit `/api/api/...` requests.

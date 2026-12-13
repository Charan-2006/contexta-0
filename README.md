# CONTEXTA

## Autonomous Context-Aware Threat Intelligence & Business Risk Platform

<p align="center">
  <img src="https://img.shields.io/badge/Python-3.11+-blue?style=for-the-badge&logo=python" alt="Python">
  <img src="https://img.shields.io/badge/Next.js-14-black?style=for-the-badge&logo=next.js" alt="Next.js">
  <img src="https://img.shields.io/badge/FastAPI-0.100+-green?style=for-the-badge&logo=fastapi" alt="FastAPI">
  <img src="https://img.shields.io/badge/PostgreSQL-15+-blue?style=for-the-badge&logo=postgresql" alt="PostgreSQL">
  <img src="https://img.shields.io/badge/Google%20Gemini-AI-orange?style=for-the-badge&logo=google" alt="Gemini">
</p>

---

## Table of Contents

- [Overview](#overview)
- [Architecture](#architecture)
- [System Workflow](#system-workflow)
- [Core Components](#core-components)
  - [Multi-Agent SOC System](#1-multi-agent-soc-system)
  - [BWVS Risk Scoring](#2-bwvs-risk-scoring-engine)
  - [Digital Twin Network](#3-digital-twin-network-simulation)
  - [Private Blockchain Ledger](#4-private-blockchain-ledger)
  - [CVE Feed Collector](#5-cve-feed-collector)
  - [Playbook Engine](#6-playbook-engine-human-in-the-loop)
  - [ML Models](#7-ml-models)
- [Data Flow Diagrams](#data-flow-diagrams)
- [Tech Stack](#tech-stack)
- [Getting Started](#getting-started)
- [Testing](#testing)
- [API Reference](#api-reference)
- [Project Structure](#project-structure)

---

## Overview

**Contexta** is an enterprise-grade Security Operations Center (SOC) platform that combines AI-powered multi-agent analysis, custom risk scoring (BWVS), network topology simulation, and tamper-evident audit logging to provide context-aware threat intelligence and business risk assessment.

### Key Capabilities

| Feature                 | Description                                                                 |
| ----------------------- | --------------------------------------------------------------------------- |
| **AI-Powered Analysis** | Multi-agent system with specialized roles for comprehensive threat analysis |
| **BWVS Scoring**        | Business-Weighted Vulnerability Scoring that considers operational context  |
| **Digital Twin**        | Network topology simulation for attack path analysis                        |
| **Audit Ledger**        | Tamper-evident hash chain stored in the database                            |
| **Automated Response**  | Playbooks with human approval before any containment action                  |
| **ML Detection**        | Three trained models served by the API, with published held-out metrics      |
| **CVE Intelligence**    | Real-time vulnerability feed from CISA KEV and NVD                          |

---

## Architecture

### High-Level System Architecture

The browser only ever talks to the Next.js origin. A server-side route handler
([`frontend/app/api/[...path]/route.ts`](frontend/app/api/%5B...path%5D/route.ts)) forwards `/api/*` to
FastAPI at `BACKEND_INTERNAL_URL`, read at runtime, so the same build works everywhere and no backend
address reaches the browser.

```mermaid
graph TB
    BROWSER[Browser]

    subgraph Frontend["Next.js 14 (:3000)"]
        UI[SOC dashboard, 15 views]
        PROXY["/api/* proxy"]
    end

    subgraph Backend["FastAPI (:8000)"]
        MW[Correlation ID, rate limiting]
        AUTH[JWT + roles]
        ROUTES[API routes]
        ORCH[Agent orchestrator]
        BWVS[BWVS engine]
        TWIN[Digital twin]
        PLAY[Playbooks + approvals]
        ML[ML inference]
        LEDGER[Audit ledger]
        SCHED[Background scheduler]
    end

    DB[(PostgreSQL or SQLite)]
    REDIS[(Redis, optional)]
    GEMINI[Google Gemini, optional]
    FEEDS[CISA KEV / NVD]
    SOAR[Firewall / EDR / webhook, optional]

    BROWSER --> UI
    BROWSER --> PROXY --> MW --> AUTH --> ROUTES
    ROUTES --> ORCH & BWVS & TWIN & PLAY & ML & LEDGER
    ORCH --> GEMINI
    PLAY --> SOAR
    SCHED --> FEEDS
    SCHED --> BWVS
    ORCH & BWVS & TWIN & PLAY & LEDGER --> DB
    MW & AUTH --> REDIS
```

What happens when an optional part is missing:

| Missing | Behaviour |
| ------- | --------- |
| `GEMINI_API_KEY` | Agents use a rule-based fallback with templated text. Every result says which was used |
| Redis | Rate limits and token revocation are kept in the API process's memory |
| A connector URL | The approved action is recorded as a **dry run**; nothing is sent |
| CISA / NVD feeds | The bundled `sample_cves.json` is used |

---

## System Workflow

### Incident Analysis and Response

```mermaid
sequenceDiagram
    autonumber
    participant A as Analyst
    participant API as FastAPI
    participant ORCH as Orchestrator
    participant DB as Database + ledger
    participant P as Playbook engine
    participant B as Second approver
    participant X as Connector

    A->>API: POST /api/incidents/
    API->>DB: incident + ledger block
    A->>API: POST /api/agents/analyze/{incident_id}
    API->>ORCH: run 3-stage DAG
    ORCH->>ORCH: 1. Analyst
    ORCH->>ORCH: 2. Intel and Forensics in parallel
    ORCH->>ORCH: 3. Business, then Response
    ORCH->>DB: analyses + consensus + ledger block
    API-->>A: consensus report

    A->>API: POST /api/playbooks/{id}/execute {target}
    API->>P: run steps
    P-->>A: PENDING_APPROVAL before a destructive step
    B->>API: POST /api/playbooks/executions/{id}/approve
    Note over API,B: Four-eyes: the requester gets 403.<br/>Tier-0 targets need an admin.
    API->>P: resume
    P->>X: dispatch, or dry run if not configured
    P->>DB: result + ledger block
```

---

## Core Components

### 1. Multi-Agent SOC System

Five agents run as a three-stage graph. Each stage sees the findings of the stages before it. With a
Gemini key the model writes the analysis; without one, or when a call fails, the rule-based fallback does.

```mermaid
graph LR
    INCIDENT[Incident + linked risk, asset, logs] --> AN
    AN["1. Analyst<br/>triage"] --> INT["2. Intel<br/>threat intelligence"]
    AN --> FOR["2. Forensics<br/>evidence"]
    INT --> BUS["3. Business<br/>impact"]
    FOR --> BUS
    BUS --> RES["3. Response<br/>action plan"]
    RES --> CONSENSUS[Consensus report]
    CONSENSUS --> DB[(incident_analyses)]
```

Agent health in the UI (`GET /api/agents/status`) is calculated from the stored `incident_analyses`
rows: run counts, success rate, confidence, last run, and Gemini versus fallback.

#### Agent Responsibilities

| Agent         | Role                              | Key Outputs                                |
| ------------- | --------------------------------- | ------------------------------------------ |
| **Analyst**   | Initial triage & classification   | Attack type, vector, severity              |
| **Intel**     | Threat intelligence & attribution | TTPs, threat actors, IOCs                  |
| **Forensics** | Evidence analysis                 | Timeline, artifacts, chain of custody      |
| **Business**  | Business impact assessment        | Financial impact, compliance, stakeholders |
| **Response**  | Response planning                 | Actions, playbooks, resources              |

#### Agent Analysis Flow

```mermaid
flowchart LR
    subgraph Input
        I1[Logs]
        I2[Alerts]
        I3[Context]
    end

    subgraph Processing
        A1[Parse & Classify]
        A2[Enrich with CTI]
        A3[Correlate Events]
        A4[Score Risk]
    end

    subgraph Output
        O1[Classification]
        O2[Recommendations]
        O3[Action Items]
    end

    I1 & I2 & I3 --> A1 --> A2 --> A3 --> A4 --> O1 & O2 & O3
```

---

### 2. BWVS Risk Scoring Engine

**Business-Weighted Vulnerability Score (BWVS)** is a custom risk scoring methodology that enhances traditional CVSS by incorporating business context.

#### BWVS Formula

```
BWVS = (CVSS*0.20 + Exploit*0.20 + Exposure*0.15 + Asset_Crit*0.20 + Business_Impact*0.15 + AI_Relevance*0.10) * 10
```

```mermaid
pie title BWVS Weight Distribution
    "CVSS Score" : 20
    "Exploit Availability" : 20
    "Asset Criticality" : 20
    "Exposure Level" : 15
    "Business Impact" : 15
    "AI Relevance" : 10
```

#### BWVS Calculation Flow

```mermaid
flowchart TB
    subgraph Inputs["Input Factors"]
        CVSS[CVSS Score]
        EXPLOIT[Exploit Status]
        EXPOSURE[Exposure Level]
        ASSET[Asset Criticality]
        IMPACT[Business Impact]
        AI[AI Relevance]
    end

    subgraph Weights["Apply Weights"]
        W1["x0.20"]
        W2["x0.20"]
        W3["x0.15"]
        W4["x0.20"]
        W5["x0.15"]
        W6["x0.10"]
    end

    subgraph Calculation["Calculate"]
        SUM[Sum Weighted Scores]
        MULT["x10"]
        SCORE["Final BWVS: 0-100"]
    end

    CVSS --> W1 --> SUM
    EXPLOIT --> W2 --> SUM
    EXPOSURE --> W3 --> SUM
    ASSET --> W4 --> SUM
    IMPACT --> W5 --> SUM
    AI --> W6 --> SUM
    SUM --> MULT --> SCORE
```

#### Priority Ranking Formula

For the Top-10 Risk Dashboard:

```
Priority = BWVS * Freshness * TrendFactor
```

| Factor          | Range       | Rule                                                                       |
| --------------- | ----------- | -------------------------------------------------------------------------- |
| **Freshness**   | `0.5 - 1.0` | 1.0 for the first 24 h, or if seen in the last hour; then linear decay to 0.5 |
| **TrendFactor** | `0.7 - 1.5` | 1.5 when occurrences rise by more than half, 0.7 when they halve, else 1.0 |

#### Risk Level Thresholds

| BWVS Range | Risk Level |
| ---------- | ---------- |
| 80-100     | Critical   |
| 60-79      | High       |
| 40-59      | Medium     |
| 0-39       | Low        |

---

### 3. Digital Twin Network Simulation

The **Digital Twin Engine** uses NetworkX to create a virtual representation of your network infrastructure for attack path analysis.

```mermaid
graph TB
    subgraph DigitalTwin["Digital Twin Engine"]
        subgraph Network["Network Topology"]
            DMZ[DMZ Server]
            WEB[Web Server]
            FW[Firewall]
            APP[App Server]
            DB[(Database)]
            FILE[File Server]
            DC[Domain Controller]
            BACKUP[Backup Server]
        end

        DMZ --- FW
        FW --- WEB & APP
        WEB --- APP
        APP --- DB & FILE
        DB --- BACKUP
        FILE --- DC
        BACKUP --- DC
    end

    subgraph Analysis["Analysis Capabilities"]
        BFS[BFS Attack Paths]
        DFS[DFS Attack Paths]
        LATERAL[Lateral Movement]
        BLAST[Blast Radius]
    end

    Network --> BFS & DFS & LATERAL & BLAST
```

#### Attack Path Discovery

```mermaid
flowchart LR
    subgraph BFS["BFS (Breadth-First)"]
        B1[Find Shortest Paths]
        B2[Minimum Hops]
        B3[Emergency Triage]
    end

    subgraph DFS["DFS (Depth-First)"]
        D1[Find ALL Paths]
        D2[Comprehensive Analysis]
        D3[Security Assessment]
    end

    COMP[Compromised Asset] --> BFS & DFS
    BFS --> CRITICAL[Critical Assets]
    DFS --> CRITICAL
```

#### Lateral Movement Simulation

```mermaid
stateDiagram-v2
    [*] --> InitialCompromise
    InitialCompromise --> Reconnaissance
    Reconnaissance --> CredentialHarvest
    CredentialHarvest --> PrivilegeEscalation
    PrivilegeEscalation --> LateralMovement
    LateralMovement --> DataExfiltration
    LateralMovement --> Persistence
    DataExfiltration --> [*]
    Persistence --> LateralMovement
```

---

### 4. Private Blockchain Ledger

A hash chain in the `ledger_blocks` table. It is **tamper-evident**, not tamper-proof: changing a stored
block makes `GET /api/ledger/verify` report the chain as broken. It is a single private chain, not a
distributed blockchain, so someone who can rewrite the whole table can rebuild it.

#### Hash Chain Structure

```
hash = SHA256(prev_hash + data)
```

```mermaid
graph LR
    subgraph Genesis["Block 0 (Genesis)"]
        G_H["hash: a1b2c3..."]
        G_P["prev: 0000..."]
        G_D["data: genesis"]
    end

    subgraph Block1["Block 1"]
        B1_H["hash: d4e5f6..."]
        B1_P["prev: a1b2c3..."]
        B1_D["event: incident_created"]
    end

    subgraph Block2["Block 2"]
        B2_H["hash: g7h8i9..."]
        B2_P["prev: d4e5f6..."]
        B2_D["event: analysis_complete"]
    end

    subgraph Block3["Block N"]
        B3_H["hash: j1k2l3..."]
        B3_P["prev: g7h8i9..."]
        B3_D["event: ..."]
    end

    Genesis --> Block1 --> Block2 --> Block3
```

#### Ledger Event Types

```mermaid
graph TB
    subgraph Events["Event Categories"]
        subgraph Incident["Incident Events"]
            IE1[incident_created]
            IE2[incident_updated]
            IE3[incident_closed]
        end

        subgraph Analysis["Analysis Events"]
            AE1[analysis_started]
            AE2[agent_invoked]
            AE3[consensus_generated]
        end

        subgraph Risk["Risk Events"]
            RE1[risk_calculated]
            RE2[risk_escalated]
            RE3[risk_mitigated]
        end

        subgraph Response["Response Events"]
            RSE1[playbook_triggered]
            RSE2[action_taken]
            RSE3[playbook_completed]
        end
    end
```

---

### 5. CVE Feed Collector

Real-time vulnerability intelligence from authoritative sources.

```mermaid
flowchart LR
    subgraph Sources["External Sources"]
        CISA[CISA KEV<br/>Known Exploited]
        NVD[NVD<br/>All CVEs]
    end

    subgraph Collector["CVE Collector"]
        FETCH[Fetch CVEs]
        PARSE[Parse & Normalize]
        ENRICH[Enrich Data]
        STORE[Store in DB]
    end

    subgraph Enrichment["Enrichment"]
        EXPLOIT[Exploit Availability]
        MITRE[MITRE Mapping]
        CONTEXT[Context Tags]
    end

    CISA & NVD --> FETCH --> PARSE --> ENRICH --> STORE
    EXPLOIT & MITRE & CONTEXT --> ENRICH
```

---

### 6. Playbook Engine (Human in the Loop)

Four playbooks are installed: Malware Containment, Compromised Account Response, Critical Vulnerability
Remediation, and Block Malicious IP. Steps that change something in the outside world (`isolate_host`,
`block_ip`, `disable_user`, `revoke_sessions`, `quarantine_file`) never run on their own.

```mermaid
stateDiagram-v2
    [*] --> RUNNING: execute
    RUNNING --> PENDING_APPROVAL: next step is destructive
    RUNNING --> COMPLETED: no steps left
    RUNNING --> FAILED: step error
    PENDING_APPROVAL --> RUNNING: approved by someone else
    PENDING_APPROVAL --> CANCELLED: rejected or cancelled
    COMPLETED --> [*]
    FAILED --> [*]
    CANCELLED --> [*]
```

- The target (host, IP, user) comes from the request, or else from the linked incident.
- While paused, the execution shows exactly what would be sent and how to roll it back.
- Whoever started an execution cannot approve it (`PLAYBOOK_REQUIRE_DISTINCT_APPROVER`).
- Tier-0 assets and critical incidents need an admin.

| Action | Setting | Without it |
| ------ | ------- | ---------- |
| `block_ip` | `FIREWALL_API_URL` | Dry run |
| `isolate_host` | `EDR_API_URL` | Dry run |
| `notify` | `SOAR_WEBHOOK_URL` | Dry run |
| `disable_user`, `revoke_sessions`, `quarantine_file` | No connector yet | Always a dry run |

---

### 7. ML Models

Trained by [`backend/ml/train_real_models.py`](backend/ml/train_real_models.py). The metrics come from held-out
rows and are stored in [`model_metadata.json`](backend/ml/artifacts/model_metadata.json), which `GET /api/ml/health`
returns.

| Model | Data (train / test rows) | Held-out result |
| ----- | ------------------------ | --------------- |
| **XGBoost** intrusion classifier, 10 classes | UNSW-NB15 (140,272 / 35,069) | Accuracy 0.830, weighted F1 0.811, ROC-AUC 0.965, false positives 7.9% |
| **Isolation Forest** anomaly detector, trained on normal traffic only | UNSW-NB15 (44,800 / 35,069) | ROC-AUC 0.870, F1 0.804, precision 0.951, recall 0.696, false positives 7.6% |
| **Gradient Boosting** CVE exploitability | CISA KEV + EPSS (286 / 4,152) | ROC-AUC 0.671, precision 0.026, recall 0.50 |

The exploitability model is weak: almost all of its positive predictions are wrong at the default threshold.
Use its score to compare CVEs, not as a probability. The network models were measured on UNSW-NB15 only;
expect different results on your own traffic.

---

## Data Flow Diagrams

### Complete Data Flow

```mermaid
flowchart TB
    subgraph DataSources["Data Sources"]
        SIEM[SIEM Logs]
        CVE_FEED[CVE Feeds]
        ASSETS[Asset Inventory]
        USER_INPUT[User Input]
    end

    subgraph Processing["Processing Layer"]
        INGEST[Data Ingestion]
        NORMALIZE[Normalization]
        CORRELATE[Correlation Engine]
    end

    subgraph Analysis["Analysis Layer"]
        AGENTS[Multi-Agent Analysis]
        BWVS_CALC[BWVS Calculation]
        TWIN_SIM[Digital Twin Simulation]
    end

    subgraph Storage["Storage Layer"]
        PG[(PostgreSQL)]
        REDIS[(Redis)]
        LEDGER[(Blockchain)]
    end

    subgraph Output["Output Layer"]
        DASH[Dashboard]
        ALERTS[Alerts]
        REPORTS[Reports]
        API_OUT[API Response]
    end

    DataSources --> Processing --> Analysis
    Analysis --> Storage
    Storage --> Output

    INGEST --> PG
    CORRELATE --> REDIS
    AGENTS --> LEDGER
```

### Request Flow

```mermaid
sequenceDiagram
    participant C as Browser
    participant N as Next.js
    participant F as FastAPI
    participant R as Redis or memory
    participant D as Database

    C->>N: GET /api/... (Bearer token)
    N->>N: drop forged forwarding headers
    N->>F: forward to BACKEND_INTERNAL_URL
    F->>R: rate limit, then token revocation check
    alt over the limit
        F-->>C: 429 with Retry-After
    else allowed
        F->>D: check the user is active, run query
        F-->>N: JSON
        N-->>C: same status and body
    end
    Note over N: 502 JSON if the backend is unreachable
```

---

## Tech Stack

### Backend

| Technology         | Purpose                  |
| ------------------ | ------------------------ |
| **Python 3.11+**   | Core language            |
| **FastAPI**        | Async web framework      |
| **SQLAlchemy 2.0** | Async ORM                |
| **PostgreSQL**     | Production database (SQLite for local development) |
| **Redis**          | Rate limits & token revocation (optional) |
| **XGBoost, scikit-learn** | ML models |
| **Google Gemini**  | AI/LLM provider          |
| **NetworkX**       | Graph-based digital twin |
| **APScheduler**    | Background tasks         |
| **Docker**         | Containerization         |

### Frontend

| Technology       | Purpose            |
| ---------------- | ------------------ |
| **Next.js 14**   | React framework    |
| **TypeScript**   | Type safety        |
| **TailwindCSS**  | Styling            |
| **Recharts**     | Data visualization |
| **Lucide React** | Icons              |

---

## Getting Started

### Prerequisites

- Python 3.11
- Node.js 20
- Docker, only for the container setup. PostgreSQL, Redis and a Gemini key are optional locally

### Local Development

**1. Backend** (http://localhost:8000, API docs at `/docs`)

Windows PowerShell:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

Linux / macOS:

```bash
cd backend
python3.11 -m venv .venv && source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
python -m alembic upgrade head
python -m uvicorn app.main:app --reload --port 8000
```

The default `.env` uses SQLite. An empty database is filled with sample assets, CVEs, risks and incidents
on first start; set `SEED_DEMO_DATA=false` to keep it empty.

**2. Create an admin.** No account is seeded, and registration only creates analysts. From `backend/`, with
the virtual environment's Python:

```bash
python scripts/create_admin.py --email you@example.com --username you
```

You need a second user to approve destructive playbooks (four-eyes rule).

**3. Frontend** (http://localhost:3000)

```bash
cd frontend
npm ci
npm run dev
```

No `.env.local` is needed: `/api/*` is proxied to `http://127.0.0.1:8000`. Set `BACKEND_INTERNAL_URL` if the
backend runs somewhere else.

### Docker

```bash
cp .env.example .env        # set SECRET_KEY, JWT_SECRET_KEY and POSTGRES_PASSWORD
docker compose up -d --build
docker compose exec backend python scripts/create_admin.py --email you@example.com --username you
```

Open http://localhost:3000. Migrations run when the backend starts. PostgreSQL and Redis are not published,
and the API is reachable only from the host itself. See [DEPLOYMENT.md](DEPLOYMENT.md) for TLS, cloud
hosting and the settings to change for real data.

---

## Testing

```bash
# backend/ (isolated temporary SQLite database)
python -m pytest -v
python scripts/smoke_test.py

# frontend/
npx tsc --noEmit
npm run lint
npm run build

# Browser test against a running stack
npx playwright install chromium
E2E_EMAIL=you@example.com E2E_PASSWORD=... npx playwright test
```

In PowerShell set the variables first: `$env:E2E_EMAIL = "..."; $env:E2E_PASSWORD = "..."`.

---

## API Reference

All routes are under `/api`. Interactive docs are at `/docs` and `/redoc`; they are off when
`APP_ENV=production` unless `DEBUG=true`.

| Method | Endpoint | Description |
| ------ | -------- | ----------- |
| `POST` | `/api/auth/register`, `/login`, `/refresh`, `/logout` | Accounts and tokens; refresh tokens rotate |
| `GET`  | `/api/auth/me` | Current user |
| `GET` `POST` | `/api/assets/` | List / create assets |
| `GET`  | `/api/risks/`, `/api/risks/top10`, `/api/risks/{id}` | Risks with the six BWVS factors |
| `POST` | `/api/risks/{id}/recalculate` | Recalculate BWVS |
| `GET` `POST` | `/api/incidents/` | List / create incidents |
| `GET`  | `/api/incidents/{id}/timeline` | Incident timeline |
| `POST` | `/api/agents/analyze/{incident_id}` | Run the five-agent analysis |
| `GET`  | `/api/agents/status` | Agent health from stored runs |
| `GET`  | `/api/playbooks/`, `/api/playbooks/executions` | Playbooks and executions |
| `POST` | `/api/playbooks/{id}/execute` | Start a playbook with a target |
| `POST` | `/api/playbooks/executions/{id}/approve`, `/reject`, `/cancel` | Decide on a paused execution |
| `GET`  | `/api/ledger/blocks`, `/api/ledger/verify` | Audit blocks, chain verification |
| `GET`  | `/api/twin/export`, `/api/twin/blast-radius/{asset_id}` | Network map, blast radius |
| `POST` | `/api/twin/simulate` | Simulate ransomware, APT, insider or DDoS |
| `GET`  | `/api/ml/health` | Model status and held-out metrics |
| `POST` | `/api/ml/predict`, `/api/ml/predict-vulnerability` | Run the models |
| `GET`  | `/api/cves/`, `/api/cves/trending` | Tracked CVEs |
| `POST` | `/api/logs/ingest` | Send security logs |
| `GET`  | `/api/reports/summary`, `/api/reports/export` | Reports |
| `GET` `PUT` | `/api/settings` | Platform settings |
| `GET`  | `/health`, `/health/detailed`, `/metrics` | Health and Prometheus metrics (no `/api` prefix) |

**No login required:** `/api/auth/register`, `/login` and `/refresh`, `/api/risks/top10/public`,
`/api/cves/public/*`, `/api/ml/health`, `/health*`, `/metrics`. Outside production, twin read routes and
`POST /api/cves/public/collect` are open too.

**Errors:** 401 not signed in, 403 wrong role or four-eyes rule, 422 invalid input, 429 rate limited
(`{"detail": "Too Many Requests", "retry_after": 42}`).

---

## Project Structure

```
Contexta/
├── docker-compose.yml          # Production-style stack
├── .env.example                # Variables for that stack
├── DEPLOYMENT.md
├── backend/
│   ├── app/
│   │   ├── agents/             # Five agents + 3-stage orchestrator
│   │   ├── api/routes/         # REST routes
│   │   ├── auth/               # JWT, roles, revocation
│   │   ├── ingestion/          # CVE collector, log generator
│   │   ├── playbooks/          # SOAR connectors
│   │   ├── risk_engine/        # BWVS and ranking
│   │   ├── services/           # Business logic
│   │   ├── twin/               # Digital twin
│   │   └── workers/            # Scheduler (runs inside the API process)
│   ├── migrations/             # Alembic
│   ├── ml/artifacts/           # Trained models + metadata
│   ├── scripts/                # create_admin.py, smoke_test.py
│   └── tests/
├── frontend/
│   ├── app/api/[...path]/      # Proxy to the backend
│   ├── components/             # Views; soc/ holds the dashboard tabs
│   ├── e2e/                    # Playwright test
│   └── lib/                    # API client, error messages
└── docs/
```

---

## Additional Documentation

- [Agent System Documentation](docs/AGENTS.md)
- [BWVS Scoring Methodology](docs/BWVS.md)
- [Digital Twin Engine](docs/DIGITAL_TWIN.md)
- [Blockchain Ledger](docs/LEDGER.md)
- [API Reference](docs/API_DOCUMENTATION.md)
- [Attack Simulator Guide](docs/ATTACK_SIMULATOR_GUIDE.md)
- [Gemini AI Setup](docs/GEMINI_VERIFICATION.md)

---

## Security Considerations

- Roles (admin, analyst, viewer) are checked on the server. Registration cannot grant admin
- With `APP_ENV=production` the API refuses to start with placeholder or short secrets
- Logout revokes tokens, refresh tokens rotate, and disabled users are locked out at once
- Rate limits per client address: 100 requests a minute, and 10 for login, registration and agent analysis
- Forwarding headers from clients are ignored unless `TRUSTED_PROXY_HOPS` is set

Known limits:

- Registration is open to anyone who can reach the site. Put it behind a VPN or SSO proxy if that matters
- Tokens are kept in browser local storage, so a cross-site scripting bug could expose them
- Two-factor, token-lifetime and log-retention options in Settings are saved but not enforced
- Run one backend process: the scheduler and the digital twin live inside it

---

## License

Proprietary - Contexta Platform


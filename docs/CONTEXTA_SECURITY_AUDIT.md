# CONTEXTA — Application & AI Security Audit

> **Audit Scope:** Phase 8 (OWASP Top 10, Auth/RBAC, Secrets, AI/Agent Security, Audit Integrity & Dependencies)  
> **Repository:** `D:\Projects\Contexta`  
> **Audit Date:** 2026-12-12  
> **Security Maturity Score:** **28 / 100**  
> *(All secret values in environment files remain redacted.)*

---

## 1. Executive Security Summary

While CONTEXTA uses parameterized SQLAlchemy ORM queries (mitigating SQL injection), `bcrypt` password hashing, and RSA/SHA-256 chain verification utilities, its **authentication boundary, administrative controls, session lifecycle, and audit persistence are unsuitable for production**. Most critically, an unauthenticated administrative endpoint allows anyone to wipe and reseed the core database tables, an authentication helper silently authenticates unauthenticated or invalid requests as a synthetic `analyst` (`demo-user`), and there is zero rate limiting or JWT revocation.

### Findings by Severity

| Severity | Count | Key Issues |
|---|---:|---|
| **CRITICAL** | 2 | Unauthenticated database wipe/reseed (`/api/admin/reseed`); `get_current_user_optional` auth bypass fabricating `demo-user` across Twin & Agent write/analyze routes |
| **HIGH** | 5 | Missing RBAC enforcement on destructive CRUD/playbook endpoints; stateless logout & unverified `is_active` on JWT claims; JWTs stored in `localStorage` + refresh token in URL query string; missing API rate limiting; weak default secret fallbacks without startup validation |
| **MEDIUM** | 5 | Volatile in-memory audit ledger (`/api/ledger/*` resets on restart or `/reset`); permissive CORS (`allow_methods=["*"]`, `allow_headers=["*"]` with `allow_credentials=True`); LLM prompt injection & sensitive SOC data egress risk; deprecated `google-generativeai` + historical leaked-key note; unauthenticated ML & public endpoints (`DEBUG` / `/docs` exposed) |
| **LOW** | 2 | Unconfigured ESLint / unchecked JSX (`ContexaSOC.jsx`); unsafe `.pkl` serialization pattern in offline ML training script (`joblib.dump`) |
| **INFORMATIONAL** | 2 | SQL injection posture (parameterized SQLAlchemy ORM); non-root container user (`USER contexta` in `backend/Dockerfile`) |

---

## 2. Detailed Security Findings

### CRITICAL Findings

#### SEC-01 — Unauthenticated Destructive Admin Endpoints (`force_reseed`)
- **Severity:** **CRITICAL** (OWASP A01: Broken Access Control)
- **Affected Files:** [`backend/app/api/routes/admin.py:53-98, 125-277`](file:///d:/Projects/Contexta/backend/app/api/routes/admin.py#L53-L98), [`backend/app/services/seeder.py:1115-1118`](file:///d:/Projects/Contexta/backend/app/services/seeder.py#L1115-L1118)
- **Evidence:** None of the endpoints in `admin.py` (`/reseed`, `/health`, `/clear-cache`, `/stats`) inject `get_current_active_user` or `require_role([UserRole.ADMIN])` (`Depends` is only used for `get_db`). Calling `POST /api/admin/reseed` with `{"force_reseed": true}` triggers `seeder.clear_and_reseed()`, deleting `RiskScore`, `Risk`, `CVE`, and `Asset` rows unauthenticated. Confirmed live in ASGI test (`GET /api/admin/stats` returned HTTP `200` with zero `Authorization` header, [`steps/228/output.txt:308-309`]).
- **Impact:** Any unauthenticated network caller can wipe core operational risk/asset/CVE tables, flush Redis (`POST /api/admin/clear-cache`), and enumerate infrastructure inventory statistics.
- **Remediation:** Require `Depends(require_role([UserRole.ADMIN]))` on `/reseed`, `/clear-cache`, and `/stats`; disable destructive `clear_and_reseed` completely in non-dev environments.

#### SEC-02 — Silent Authentication Bypass in `get_current_user_optional`
- **Severity:** **CRITICAL** (OWASP A07: Identification & Authentication Failures)
- **Affected Files:** [`backend/app/auth/jwt.py:300-331`](file:///d:/Projects/Contexta/backend/app/auth/jwt.py#L300-L331), [`backend/app/api/routes/twin.py:25-610`](file:///d:/Projects/Contexta/backend/app/api/routes/twin.py#L25-L610), [`backend/app/api/routes/agents.py:479-488`](file:///d:/Projects/Contexta/backend/app/api/routes/agents.py#L479-L488)
- **Evidence:** `get_current_user_optional()` never returns `None`. Both when no Bearer token is provided and when `verify_token()` raises `HTTPException` (expired, forged, or malformed token), it catches the exception and returns `TokenData(user_id="demo-user", email="demo@contexta.io", role="analyst", ...)`. All 12 Digital Twin routes (`POST /api/twin/simulate`, `/simulate-attack`, etc.) and `POST /api/agents/analyze/{incident_id}` depend on this helper. Confirmed live in ASGI test (`POST /api/twin/simulate` succeeded HTTP `200` unauthenticated, logging `user_id: "demo-user"`).
- **Impact:** Attackers can trigger expensive Gemini LLM analyses (`POST /api/agents/analyze/{incident_id}` — wallet/quota exhaustion DoS) and query internal network topology paths/simulations without valid credentials.
- **Remediation:** Return `None` from `get_current_user_optional` when unauthenticated, reject invalid tokens with `401 Unauthorized`, and enforce `get_current_active_user` on all write/compute/topology endpoints.

---

### HIGH Findings

#### SEC-03 — Incomplete RBAC Enforcement & Missing Resource Ownership Checks
- **Severity:** **HIGH** (OWASP A01: Broken Access Control / IDOR)
- **Affected Files:** [`backend/app/auth/jwt.py:198-230`](file:///d:/Projects/Contexta/backend/app/auth/jwt.py#L198-L230), [`backend/app/api/routes/assets.py:111-164`](file:///d:/Projects/Contexta/backend/app/api/routes/assets.py#L111-L164), [`backend/app/api/routes/incidents.py:132-259`](file:///d:/Projects/Contexta/backend/app/api/routes/incidents.py#L132-L259), [`backend/app/api/routes/playbooks.py:91-219`](file:///d:/Projects/Contexta/backend/app/api/routes/playbooks.py#L91-L219), [`backend/app/api/routes/ledger.py:244`](file:///d:/Projects/Contexta/backend/app/api/routes/ledger.py#L244)
- **Evidence:** `require_role([UserRole.ADMIN])` is enforced on `POST /api/ledger/reset`, while destructive/sensitive routes (`DELETE /api/assets/{asset_id}`, `PUT /api/incidents/{incident_id}`, `POST /api/incidents/{incident_id}/close`, `POST /api/playbooks/{playbook_id}/execute`) only check `get_current_active_user`. Even a `VIEWER` role account (defined in `UserRole` enum) passes `get_current_active_user`. No tenant or team-level ownership filters exist.
- **Impact:** Lower-privileged users (`VIEWER` or compromised read accounts) can delete enterprise assets, close incidents, and trigger response playbooks.
- **Remediation:** Enforce role dependencies (`require_role([UserRole.ADMIN, UserRole.ANALYST])` for mutations/playbooks, `ADMIN` for destructive deletes) and record immutable attribution.

#### SEC-04 — Stateless JWT Logout, Unchecked `is_active`, and URL Query-String Refresh Tokens
- **Severity:** **HIGH** (OWASP A07: Identification & Authentication Failures)
- **Affected Files:** [`backend/app/auth/jwt.py:198-213`](file:///d:/Projects/Contexta/backend/app/auth/jwt.py#L198-L213), [`backend/app/api/routes/auth.py:147-184, 218-241`](file:///d:/Projects/Contexta/backend/app/api/routes/auth.py#L147-L241), [`frontend/lib/api/client.ts:233`](file:///d:/Projects/Contexta/frontend/lib/api/client.ts#L233), [`frontend/lib/api/index.ts:429`](file:///d:/Projects/Contexta/frontend/lib/api/index.ts#L429)
- **Evidence:**
  1. `POST /api/auth/logout` performs zero server-side token invalidation (no JTI revocation list in Redis/DB).
  2. `get_current_active_user()` (`jwt.py:198-213`) never queries the `users` table to verify `user.is_active` or role changes; compromised or deactivated accounts retain full API access until JWT expiry.
  3. `POST /api/auth/refresh` accepts `refresh_token: str` as a **query parameter** (`/auth/refresh?refresh_token=...`), and frontend callers append the token to the URL (`client.ts:233`, `index.ts:429`).
- **Impact:** Logged-out or disabled user tokens remain usable; refresh tokens leak into HTTP server access logs, reverse proxy logs, and browser history.
- **Remediation:** Implement Redis-backed JTI revocation + `is_active` DB/cache check, and move `refresh_token` into `HttpOnly; Secure; SameSite=Lax` cookies or JSON request body.

#### SEC-05 — JWT Access & Refresh Tokens Stored in `localStorage`
- **Severity:** **HIGH** (OWASP A02 / XSS Token Theft)
- **Affected Files:** [`frontend/lib/api/client.ts:40-60`](file:///d:/Projects/Contexta/frontend/lib/api/client.ts#L40-L60)
- **Evidence:** `apiClient` reads and writes `accessToken` and `refreshToken` directly in `localStorage`.
- **Impact:** Any Cross-Site Scripting (XSS) vulnerability or malicious third-party browser extension can exfiltrate both access and long-lived refresh tokens.
- **Remediation:** Migrate session tokens to `HttpOnly`, `Secure`, `SameSite=Strict/Lax` cookies set by FastAPI, paired with strict Content Security Policy (CSP) headers.

#### SEC-06 — Missing Rate Limiting (Contradicts `config.py` & `DEPLOYMENT.md`)
- **Severity:** **HIGH** (OWASP A04 / Availability & Brute Force)
- **Affected Files:** [`backend/app/config.py:79`](file:///d:/Projects/Contexta/backend/app/config.py#L79), [`backend/app/api/routes/auth.py:96`](file:///d:/Projects/Contexta/backend/app/api/routes/auth.py#L96), [`DEPLOYMENT.md:181`](file:///d:/Projects/Contexta/DEPLOYMENT.md#L181)
- **Evidence:** `Settings.rate_limit_per_minute = 100` is declared in `config.py`, and `DEPLOYMENT.md` describes Redis rate limiting, yet zero rate-limiting middleware (`slowapi`, Redis token bucket, or Nginx limit) exists in `backend/app/main.py` or `requirements.txt`.
- **Impact:** `/api/auth/login`, `/api/auth/register`, and `/api/agents/analyze/*` are exposed to credential stuffing, brute-force password guessing, and LLM cost/quota DoS.
- **Remediation:** Implement Redis-backed sliding-window rate limiting (`slowapi` or custom ASGI middleware) with strict limits on `/api/auth/*` and `/api/agents/*`.

#### SEC-07 — Weak Hardcoded Default Secrets Without Production Guardrails
- **Severity:** **HIGH** (OWASP A02: Cryptographic Failures)
- **Affected Files:** [`backend/app/config.py:22, 39`](file:///d:/Projects/Contexta/backend/app/config.py#L22-L39), [`docker-compose.yml:9, 51, 55`](file:///d:/Projects/Contexta/docker-compose.yml#L9-L55)
- **Evidence:** `config.py` sets hardcoded defaults (`secret_key = "change-me-in-production"`, `jwt_secret_key = "jwt-secret-change-me"`) and `docker-compose.yml` defaults to `contexta_password`, `contexta-super-secret-key-production-change-me`, and `contexta-jwt-secret-key-production-change-me` with no startup check blocking boot if defaults are active in production.
- **Impact:** If deployed without overriding environment variables, attackers can forge arbitrary `ADMIN` HS256 JWTs using the public repository default secret.
- **Remediation:** Fail fast during FastAPI startup if `ENVIRONMENT == "production"` and secrets match known placeholders or fail minimum entropy length (`>= 32` bytes).

---

### MEDIUM Findings

#### SEC-08 — Tamperable & Volatile In-Memory Audit Ledger (`ledger/chain.py` vs `ledger_blocks`)
- **Severity:** **MEDIUM** (OWASP A09: Security Logging & Monitoring Failures)
- **Affected Files:** [`backend/app/api/routes/ledger.py:21-260`](file:///d:/Projects/Contexta/backend/app/api/routes/ledger.py#L21-L260), [`backend/app/ledger/chain.py`](file:///d:/Projects/Contexta/backend/app/ledger/chain.py), [`backend/app/services/ledger_service.py`](file:///d:/Projects/Contexta/backend/app/services/ledger_service.py)
- **Evidence:** `/api/ledger/*` reads/writes an in-memory `BlockchainLedger` singleton (`get_ledger()`), which wipes back to Genesis on every container/process restart (verified live in ASGI restart test: `4` blocks → `2` blocks, [`steps/228/output.txt:470, 610`]) and exposes `POST /api/ledger/reset` (`ledger.py:244`). Meanwhile, `backend/contexta.db` table `ledger_blocks` has `0` rows.
- **Impact:** A critical SOC forensic guarantee (immutable audit trail) is non-persistent across restarts and resets silently, allowing loss of attacker/analyst activity records.
- **Remediation:** Route all `/api/ledger/*` reads/writes through DB-backed `LedgerService` (PostgreSQL append-only table with DB trigger/permissions forbidding `UPDATE`/`DELETE` + periodic external hash anchoring), and remove `/reset` in production.

#### SEC-09 — Overly Permissive CORS & Unconditional OpenAPI Docs Exposure
- **Severity:** **MEDIUM** (OWASP A05: Security Misconfiguration)
- **Affected Files:** [`backend/app/main.py:110-121`](file:///d:/Projects/Contexta/backend/app/main.py#L110-L121), `.env` (`DEBUG` / `.env` config)
- **Evidence:** `CORSMiddleware` is configured with `allow_credentials=True`, `allow_methods=["*"]`, and `allow_headers=["*"]`; Swagger (`/docs`) and ReDoc (`/redoc`) are unconditionally enabled (`main.py:110-111`). Local `.env` also has `GEMINI_API_KEY` empty and dev settings active.
- **Impact:** Broad wildcard methods/headers with credentials increase CSRF/cross-origin exposure for trusted origin subsets; `/docs` aids attacker API reconnaissance in production.
- **Remediation:** Restrict `allow_methods` and `allow_headers` explicitly, disable `/docs` and `/redoc` when `debug=False`, and add security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Strict-Transport-Security`, `CSP`).

#### SEC-10 — LLM Prompt Injection, Sensitive Data Egress & Unconstrained Agent Trust
- **Severity:** **MEDIUM** (OWASP LLM01: Prompt Injection, LLM02: Insecure Output Handling, LLM06: Sensitive Information Disclosure)
- **Affected Files:** [`backend/app/services/gemini_service.py:139-891`](file:///d:/Projects/Contexta/backend/app/services/gemini_service.py#L139-L891), [`backend/app/agents/base.py`](file:///d:/Projects/Contexta/backend/app/agents/base.py), [`backend/app/agents/response.py`](file:///d:/Projects/Contexta/backend/app/agents/response.py)
- **Evidence:**
  1. Unsanitized CVE descriptions, incident titles, IOCs, and asset hostnames/IPs are interpolated directly into f-string LLM prompts without input delimiter escaping or injection sanitization. Malicious text embedded in an external CVE description or SIEM log could manipulate agent severity or recommended commands.
  2. Internal infrastructure metadata (`asset`, `ip_address`, `daily_revenue_impact`, IOCs) would be transmitted to Google Gemini's external API once `GEMINI_API_KEY` is configured, without PII/secret redaction or organizational data-classification filtering.
  3. While `ResponseAgent` currently only returns simulated JSON recommendations (`playbook_service.py` uses `asyncio.sleep`), wiring real EDR/firewall actions later without mandatory **human-in-the-loop (HITL)** approval gates would allow prompt-injected incidents to isolate production servers.
- **Remediation:** Redact sensitive hostnames/credentials before external LLM calls (or host private/VPC-isolated models), wrap untrusted data in XML/delimiters with Pydantic schema validation on outputs, and enforce explicit two-step analyst approval before any destructive automated action.

#### SEC-11 — Deprecated `google-generativeai` SDK & Historical Secret Hygiene Warning
- **Severity:** **MEDIUM** (OWASP A06: Vulnerable and Outdated Components)
- **Affected Files:** [`backend/requirements.txt:22, 47-48`](file:///d:/Projects/Contexta/backend/requirements.txt#L22-L48), [`backend/app/services/gemini_service.py:13`](file:///d:/Projects/Contexta/backend/app/services/gemini_service.py#L13), [`docs/GEMINI_VERIFICATION.md`](file:///d:/Projects/Contexta/docs/GEMINI_VERIFICATION.md)
- **Evidence:** Importing `gemini_service.py` emits a `FutureWarning` (`steps/228/output.txt:8-15`): *"All support for the `google.generativeai` package has ended. It will no longer be receiving updates or bug fixes. Please switch to the `google.genai` package"*. Additionally, `docs/GEMINI_VERIFICATION.md` documents a prior incident where an API key had been flagged as leaked, and `GEMINI_API_KEY` is currently unconfigured (`EMPTY`) in `.env` and `backend/.env`. Older crypto pins (`cryptography==41.0.7`, `python-jose[cryptography]==3.3.0`) also warrant `pip-audit` upgrade review.
- **Remediation:** Migrate from `google-generativeai` to `google-genai`, migrate secrets to a vault/KMS (never `.env` files near git), run `pip-audit` & `npm audit`, and upgrade cryptographic dependencies (`pyjwt` + current `cryptography`).

#### SEC-12 — Unauthenticated ML & Public Exposure Surface
- **Severity:** **MEDIUM** (OWASP A01 / Excessive Data Exposure)
- **Affected Files:** [`backend/app/api/__init__.py:41-90`](file:///d:/Projects/Contexta/backend/app/api/__init__.py#L41-L90), [`backend/app/api/routes/agents.py:512`](file:///d:/Projects/Contexta/backend/app/api/routes/agents.py#L512)
- **Evidence:** `GET /api/ml/health`, `POST /api/ml/predict`, `GET /api/cves/public/*`, `GET /api/risks/top10/public`, and `POST /api/agents/analyze/demo` require no authentication. `POST /api/agents/analyze/demo` triggers Gemini API calls if a key is configured (`agents.py:512`).
- **Remediation:** Require authenticated sessions for ML inference and Gemini-backed agent routes, and ensure `/public/*` endpoints cannot expose sensitive internal asset mappings.

---

### LOW & INFORMATIONAL Findings

#### SEC-13 — Missing Static Linting & Unchecked JSX Dashboard Core (`LOW`)
- **Affected Files:** [`frontend/components/ContexaSOC.jsx`](file:///d:/Projects/Contexta/frontend/components/ContexaSOC.jsx), [`frontend/package.json`](file:///d:/Projects/Contexta/frontend/package.json)
- **Evidence:** `npm run lint` failed interactively (`exit 1` — ESLint unconfigured), and `ContexaSOC.jsx` (1,682 lines) is excluded from TypeScript checking (`npx tsc --noEmit` only checks `.ts`/`.tsx`).
- **Remediation:** Convert `ContexaSOC.jsx` to modular TypeScript `.tsx` files and configure strict ESLint security/React rules in CI.

#### SEC-14 — Pickle/Joblib Serialization Pattern in Offline ML Script (`LOW`)
- **Affected Files:** [`backend/ml/threat_detection_ml.py:650`](file:///d:/Projects/Contexta/backend/ml/threat_detection_ml.py#L650)
- **Evidence:** Saves ensemble bundle via `joblib.dump(..., "sentinel_model.pkl")`. Loading `.pkl` artifacts in production without SHA-256 verification/signing exposes deserialization code execution risks if model storage is compromised.
- **Remediation:** Export models to ONNX (`onnxruntime`) or SafeTensors where applicable, and enforce cryptographic signature verification before loading model artifacts.

#### SEC-15 — SQL Injection & Container Execution Posture (`INFORMATIONAL`)
- **Affected Files:** [`backend/app/services/*.py`](file:///d:/Projects/Contexta/backend/app/services/asset_service.py), [`backend/app/main.py:189`](file:///d:/Projects/Contexta/backend/app/main.py#L189), [`backend/Dockerfile:21`](file:///d:/Projects/Contexta/backend/Dockerfile#L21)
- **Evidence:** All checked DB queries use parameterized SQLAlchemy `select()` statements (only raw SQL is `text("SELECT 1")` health check), and `backend/Dockerfile:21` runs the container as non-root `USER contexta`.

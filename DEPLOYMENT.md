# CONTEXTA - Production Deployment Guide

This document provides step-by-step instructions for deploying Contexta to production environments:
- **Frontend**: [Vercel](https://vercel.com/) (Next.js 14 App Router)
- **Backend**: [Render](https://render.com/) or [Railway](https://railway.app/) (FastAPI / Python 3.11+)
- **Database**: Managed PostgreSQL 15+ (Render PostgreSQL, Railway PostgreSQL, Neon, or Supabase)
- **Cache**: Managed Redis 7+ (Upstash Redis, Redis Cloud, or Render/Railway Redis)

---

## 1. Pre-Flight Checklist

Before deploying to production, ensure the following requirements are fulfilled:

- [ ] **Generate Strong Secrets**:
  - `SECRET_KEY`: High-entropy string (minimum 64 hex characters).
  - `JWT_SECRET_KEY`: High-entropy string (minimum 64 hex characters).
  - Generate using: `python -c "import secrets; print(secrets.token_hex(32))"`
- [ ] **Production Flags**:
  - Set `APP_ENV=production`
  - Set `DEBUG=false`
- [ ] **Strict CORS Allowed Origins**:
  - Set `CORS_ORIGINS` to the exact Vercel frontend domain (e.g. `["https://contexta.vercel.app"]`).
  - Never use wildcard `*` with credentials in production.
- [ ] **Database Migrations**:
  - Run `alembic upgrade head` during deployment build/release step.
  - Startup `create_all()` is gated and will NOT execute when `APP_ENV=production`.
- [ ] **AI Multi-Agent API Key**:
  - Set `GEMINI_API_KEY` in backend environment variables.
  - Contexta has deterministic fallbacks if the key is empty or quota is exceeded.

---

## 2. Backend & Database Deployment (Render)

### Step 2.1: Create Managed PostgreSQL
1. Go to [Render Dashboard](https://dashboard.render.com/) -> **New** -> **PostgreSQL**.
2. Set Name: `contexta-postgres`.
3. Database: `contexta_db`.
4. User: `contexta_user`.
5. Version: `15` or newer.
6. Note the **Internal Database URL** (e.g., `postgres://contexta_user:pass@dpg-...:5432/contexta_db`).
7. Convert the URL scheme prefix to `postgresql+asyncpg://` for SQLAlchemy async driver.

### Step 2.2: Create Managed Redis
1. Go to **New** -> **Redis**.
2. Name: `contexta-redis`.
3. Note the **Internal Redis URL** (e.g., `redis://red-...:6379`).

### Step 2.3: Deploy FastAPI Web Service
1. Go to **New** -> **Web Service** -> Connect your GitHub repository (`contexta`).
2. Configure settings:
   - **Root Directory**: `backend`
   - **Runtime**: `Python 3`
   - **Build Command**:
     ```bash
     pip install --upgrade pip && pip install -r requirements.txt && alembic upgrade head
     ```
   - **Start Command**:
     ```bash
     uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 4
     ```
3. Add Environment Variables:

| Variable | Value | Notes |
| -------- | ----- | ----- |
| `APP_NAME` | `Contexta` | Platform name |
| `APP_ENV` | `production` | Enables production safeguards |
| `DEBUG` | `false` | Disables debug mode and autoreload |
| `SECRET_KEY` | *(generated secret token)* | Cryptographic session key |
| `JWT_SECRET_KEY` | *(generated secret token)* | Access & Refresh JWT signing key |
| `JWT_ALGORITHM` | `HS256` | Token algorithm |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `480` | 8 hours session duration |
| `DATABASE_URL` | `postgresql+asyncpg://<user>:<password>@<host>/<db>` | Async PostgreSQL URL |
| `DATABASE_SYNC_URL` | `postgresql://<user>:<password>@<host>/<db>` | Sync PostgreSQL URL for Alembic |
| `REDIS_URL` | `redis://<redis_host>:6379/0` | Managed Redis instance |
| `GEMINI_API_KEY` | *(your Google Gemini API Key)* | Free or Paid Tier key |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Fast, high-accuracy reasoning |
| `CORS_ORIGINS` | `["https://your-frontend.vercel.app"]` | Your Vercel frontend URL |
| `LOG_LEVEL` | `INFO` | Standard structured JSON logs |

4. Configure Health Check Path:
   - **Health Check Path**: `/health` (or `/api/admin/health`)

---

## 3. Alternative Backend Deployment (Railway)

1. Go to [Railway.app](https://railway.app/) and create a **New Project**.
2. Add **PostgreSQL** plugin and **Redis** plugin from the catalog.
3. Add **GitHub Repo** service:
   - **Root Directory**: `backend`
   - **Build Command**: `pip install -r requirements.txt && alembic upgrade head`
   - **Start Command**: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
4. In Service Variables, reference Railway plugin variables:
   - `DATABASE_URL`: `postgresql+asyncpg://${{Postgres.DATABASE_URL}}`
   - `DATABASE_SYNC_URL`: `${{Postgres.DATABASE_URL}}`
   - `REDIS_URL`: `${{Redis.REDIS_URL}}`
   - Add `JWT_SECRET_KEY`, `APP_ENV=production`, `DEBUG=false`, and `CORS_ORIGINS`.

---

## 4. Frontend Deployment (Vercel)

### Step 4.1: Import Project into Vercel
1. Log in to [Vercel](https://vercel.com/) -> **Add New...** -> **Project**.
2. Select your GitHub repository (`contexta`).
3. Set **Root Directory** to `frontend`.
4. Framework Preset: **Next.js**.

### Step 4.2: Configure Environment Variables
In the Vercel project settings under **Environment Variables**, add:

| Key | Value | Description |
| --- | ----- | ----------- |
| `NEXT_PUBLIC_API_URL` | `https://your-backend-service.onrender.com/api` | Backend API URL including `/api` prefix |
| `NEXT_PUBLIC_TOKEN_KEY` | `contexta_access_token` | Storage key for JWT token |
| `NEXT_PUBLIC_REFRESH_TOKEN_KEY` | `contexta_refresh_token` | Storage key for refresh token |

### Step 4.3: Deploy
1. Click **Deploy**.
2. Vercel will install dependencies (`npm install`), compile static assets (`next build`), and provide a production URL (e.g. `https://contexta.vercel.app`).
3. Copy this URL and update the backend's `CORS_ORIGINS` variable.

---

## 5. Post-Deployment Verification

### 5.1: Health Check Endpoints

Execute curl tests against your deployed backend:

```bash
# General application health
curl -s https://your-backend.onrender.com/health | jq

# Administrative subsystem health (DB + Redis + Ledger)
curl -s https://your-backend.onrender.com/api/admin/health | jq

# Machine Learning telemetry health
curl -s https://your-backend.onrender.com/api/ml/health | jq
```

Expected Response from `/health`:
```json
{
  "status": "healthy",
  "app_name": "Contexta",
  "version": "1.0.0",
  "environment": "production"
}
```

### 5.2: Public CVE & Risk Feed Verification
```bash
# Verify public CVE stats
curl -s https://your-backend.onrender.com/api/cves/public/stats | jq

# Verify public Top-10 risks
curl -s https://your-backend.onrender.com/api/risks/top10/public | jq
```

### 5.3: End-to-End SOC Dashboard Verification
1. Navigate to `https://your-frontend.vercel.app/login`.
2. Sign in with pre-seeded demo credentials:
   - Email: `demo-user@contexta.io`
   - Password: `demo12345`
3. Verify that:
   - **Executive Dashboard**: Renders real-time KPI metrics, active alerts, and top 10 risks.
   - **Assets View**: Displays 15 infrastructure assets.
   - **Risks View**: Displays filtered CVE vulnerabilities and BWVS calculations.
   - **Digital Twin**: Attack simulation executes and renders path traversal.
   - **Ledger View**: Displays block sequence and validates integrity (`GET /api/ledger/verify`).
   - **Playbooks**: Action execution completes and posts an event to the blockchain ledger.

---

## 6. Production Security Recommendations

1. **Secret Rotation**: Rotate `JWT_SECRET_KEY` every 90 days.
2. **Rate Limiting**: Contexta uses Redis-backed rate limiting on `/api/auth/login` to prevent brute force attacks. Ensure Redis connectivity is monitored.
3. **HTTPS Everywhere**: Vercel and Render automatically terminate TLS/SSL. Ensure all communication is enforced over HTTPS.
4. **Offline Resilience**: If external CISA/NVD feeds experience downtime or rate limiting, Contexta automatically loads `sample_cves.json`, ensuring SOC analysts always have full vulnerability visibility.


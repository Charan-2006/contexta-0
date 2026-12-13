# CONTEXTA - Production Deployment Guide

Three supported setups:

1. [Docker Compose](#2-docker-compose) on one host
2. [Render](#3-render) or [Railway](#4-railway) for the backend, with managed PostgreSQL and Redis
3. [Vercel](#5-frontend-on-vercel) for the frontend

The browser only talks to the frontend. `/api/*` is proxied on the server to `BACKEND_INTERNAL_URL`.

---

## 1. Before You Deploy

- [ ] **Generate two different secrets** for `SECRET_KEY` and `JWT_SECRET_KEY`:
  `python -c "import secrets; print(secrets.token_hex(32))"`.
  The API refuses to start if either is shorter than 32 characters or contains placeholder text.
- [ ] **Set** `APP_ENV=production` and `DEBUG=false`. This turns off the API docs, automatic table creation, the
  log generator, reseeding and anonymous access to the network map.
- [ ] **Decide about sample data.** An empty database is filled with sample assets, risks and incidents unless
  `SEED_DEMO_DATA=false`. Set it to `false` **before the first start** if the system will hold real data.
- [ ] **Run one backend process.** The scheduler and the digital twin live inside it. `--workers 4` would run every
  scheduled job four times and give each worker its own copy of the twin.
- [ ] **Review open registration.** Anyone who can reach the site can create an analyst account.

| Backend variable | Value | Notes |
| ---------------- | ----- | ----- |
| `APP_ENV` / `DEBUG` | `production` / `false` | |
| `SECRET_KEY`, `JWT_SECRET_KEY` | generated | Required |
| `DATABASE_URL` | `postgresql+asyncpg://user:pass@host:5432/db` | Required; also used by Alembic |
| `DATABASE_SYNC_URL` | `postgresql://user:pass@host:5432/db` | Required |
| `REDIS_URL` | `redis://host:6379/0` | Without Redis, revoked tokens become valid again after a restart |
| `CORS_ORIGINS` | `[]` | List an origin only if a browser calls the API directly |
| `SEED_DEMO_DATA` | `true` / `false` | See above |
| `GEMINI_API_KEY` | optional | Empty = rule-based fallback |
| `FIREWALL_API_URL`, `EDR_API_URL`, `SOAR_WEBHOOK_URL`, `SOAR_API_TOKEN` | optional | Unset = approved actions are dry runs |
| `RATE_LIMIT_PER_MINUTE` | `100` | See [client addresses](#6-client-addresses-and-rate-limits) |

If your provider's URL has `?sslmode=require`, use `?ssl=require` in `DATABASE_URL`: the async driver does not
accept `sslmode`. Keep `sslmode` in `DATABASE_SYNC_URL`.

---

## 2. Docker Compose

```bash
cp .env.example .env     # set SECRET_KEY, JWT_SECRET_KEY, POSTGRES_PASSWORD
docker compose up -d --build
docker compose exec backend python scripts/create_admin.py --email you@example.com --username you
```

The frontend is on port 3000. The API listens on the host's loopback only (`127.0.0.1:8000`); PostgreSQL and Redis
are not published. The backend applies migrations each time it starts.

**Upgrading an older copy of this stack:** PostgreSQL keeps the password from when its volume was created, so put
that old password in `.env` (it was `contexta_password` if you never set one), then change it with `ALTER USER`.

**TLS:** put a reverse proxy (Caddy, nginx, Traefik) on the host in front of port 3000 and add this to `.env`:

```
FRONTEND_BIND=127.0.0.1
TRUSTED_PROXY_HOPS=1
RATE_LIMIT_PER_MINUTE=200
```

The proxy must append the client address to `X-Forwarded-For`. Caddy does; in nginx use
`proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`.

---

## 3. Render

1. **New -> PostgreSQL**, version 15 or newer. Copy the internal URL.
2. **New -> Key Value** (Redis). Copy the internal URL.
3. **New -> Web Service** from the repository:
   - Root Directory: `backend`
   - Build Command: `pip install -r requirements.txt`
   - Start Command: `python -m alembic upgrade head && python -m uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - Health Check Path: `/health`
   - Environment: set Python to 3.11 (`PYTHON_VERSION`, for example `3.11.9`)
4. Add the variables from section 1. Change the `postgres://` prefix of the database URL to
   `postgresql+asyncpg://` for `DATABASE_URL` and to `postgresql://` for `DATABASE_SYNC_URL`.
5. Create the first admin from the service's **Shell**:
   `python scripts/create_admin.py --email you@example.com --username you`

---

## 4. Railway

1. Create a project with **PostgreSQL** and **Redis**, then add the GitHub repository with Root Directory `backend`.
   The `Dockerfile` there is used automatically and applies migrations on start.
2. Add the variables from section 1. Build the database URLs from their parts, because
   `${{Postgres.DATABASE_URL}}` already contains a scheme:

```
DATABASE_URL=postgresql+asyncpg://${{Postgres.PGUSER}}:${{Postgres.PGPASSWORD}}@${{Postgres.PGHOST}}:${{Postgres.PGPORT}}/${{Postgres.PGDATABASE}}
DATABASE_SYNC_URL=${{Postgres.DATABASE_URL}}
REDIS_URL=${{Redis.REDIS_URL}}
```

3. Create the first admin from a shell in the running service, with the command in section 3.

---

## 5. Frontend on Vercel

1. Import the repository with Root Directory `frontend` and the Next.js preset.
2. Add environment variables:

| Variable | Value | Notes |
| -------- | ----- | ----- |
| `BACKEND_INTERNAL_URL` | `https://your-backend.onrender.com` | No `/api` suffix. Server only |
| `TRUSTED_PROXY_HOPS` | `1` | Vercel sets `X-Forwarded-For` itself |
| `NEXT_PUBLIC_API_URL` | `/api` | The default; leave it unset or keep this value |

3. Deploy. Never put a secret in a `NEXT_PUBLIC_*` variable: those are compiled into the browser bundle.

Agent analysis with Gemini can take longer than a short function timeout. If analyses end in a 504, raise the
function's maximum duration in the Vercel project.

---

## 6. Client Addresses and Rate Limits

The API limits requests per client address: 100 a minute, and 10 a minute for login, registration and agent
analysis. Behind proxies it must learn the real address without trusting forged headers.

| Setup | Settings | Effect |
| ----- | -------- | ------ |
| Compose, no TLS proxy | Defaults | Everyone shares one address. Forged headers do nothing |
| Compose behind a TLS proxy | `TRUSTED_PROXY_HOPS=1`, `FRONTEND_BIND=127.0.0.1` | Limits per real client |
| Vercel + private backend | `TRUSTED_PROXY_HOPS=1`, backend `FORWARDED_ALLOW_IPS=*` | Limits per real client |
| Vercel + public backend | Leave `FORWARDED_ALLOW_IPS` unset | Users share proxy addresses; raise `RATE_LIMIT_PER_MINUTE` |

**Do not set `FORWARDED_ALLOW_IPS=*` on a backend that the internet can reach directly.** Anyone could then send a
different `X-Forwarded-For` with each request and get around the login limit.

---

## 7. Verify the Deployment

```bash
BACKEND=http://127.0.0.1:8000     # or https://your-backend.onrender.com

curl -s $BACKEND/health                  # {"status":"healthy","service":"contexta","version":"1.0.0"}
curl -s $BACKEND/health/detailed         # database, ledger and digital_twin "healthy"
curl -s $BACKEND/api/ml/health           # three models loaded
curl -s -o /dev/null -w '%{http_code}\n' $BACKEND/docs              # 404
curl -s -o /dev/null -w '%{http_code}\n' $BACKEND/api/twin/export   # 401
```

Then sign in at the frontend with the admin you created and check that:

- **Audit Ledger** shows the chain as verified.
- **Agents & Model Health** lists three models and its test inference buttons return a result.
- **Response Playbooks**: starting *Block Malicious IP* with a test address such as `203.0.113.10` ends in
  `PENDING APPROVAL`, and approving it as the same user is refused. Reject it afterwards.

The full browser test works against any deployment that shows sample data:
`BASE_URL=https://your-frontend E2E_EMAIL=... E2E_PASSWORD=... npx playwright test` from `frontend/`.

---

## 8. Operations

- **Backups:** back up PostgreSQL. It holds everything, including the audit ledger.
- **Secret rotation:** changing `JWT_SECRET_KEY` signs everyone out.
- **Monitoring:** scrape `/metrics`. It needs no login, so do not expose it to the internet. `/health` only shows that
  the process is up; `/health/detailed` also checks the database and the ledger.
- **Growth:** every risk recalculation adds rows to `risk_scores`. Prune old rows from time to time.
- **Feeds:** if CISA or NVD cannot be reached, the bundled `sample_cves.json` is used, so CVE data may be old.

"""
Milestone P0-D: secret guardrails, JWT revocation, active-user checks, refresh
via JSON body, and rate limiting.

Runs against the isolated temporary SQLite DB from conftest.py (never
backend/contexta.db). Redis points at a closed port (conftest), so these tests
exercise the in-memory fallbacks for both revocation and rate limiting.
"""

import os
import secrets

import pytest
from fastapi.testclient import TestClient
from jose import jwt as jose_jwt
from sqlalchemy import create_engine, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import NullPool

import app.database as database
import app.main as main_module
import app.models  # noqa: F401  (register all tables)
from app.auth.revocation import revocation_store
from app.config import Settings
from app.middleware.rate_limit import _match_sensitive, rate_limiter
from app.models.ledger import LedgerBlock
from app.models.user import User
from tests.auth_helpers import make_user_and_tokens

ASYNC_URL = os.environ["DATABASE_URL"]
SYNC_URL = os.environ["DATABASE_SYNC_URL"]


# ── Fixtures ────────────────────────────────────────────────────────────────

@pytest.fixture(scope="module")
def sync_engine():
    assert "contexta.db" not in ASYNC_URL and "contexta.db" not in SYNC_URL
    engine = create_engine(SYNC_URL)
    database.Base.metadata.create_all(engine)
    yield engine
    engine.dispose()


@pytest.fixture(scope="module")
def client(sync_engine):
    """App client on the temp DB (no lifespan: no seeding, no scheduler)."""
    mp = pytest.MonkeyPatch()
    async_engine = create_async_engine(ASYNC_URL, poolclass=NullPool)
    mp.setattr(database, "async_engine", async_engine)
    mp.setattr(
        database,
        "AsyncSessionLocal",
        async_sessionmaker(async_engine, class_=AsyncSession, expire_on_commit=False, autoflush=False),
    )
    revocation_store.reset()
    try:
        yield TestClient(main_module.app)
    finally:
        mp.undo()


@pytest.fixture
def user_and_tokens(sync_engine):
    return make_user_and_tokens("analyst")


def _bearer(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


# ── 1. Production secret guardrail ──────────────────────────────────────────

WEAK = {"secret_key": "change-me-in-production", "jwt_secret_key": "jwt-secret-change-me"}


def test_production_rejects_default_weak_secrets():
    s = Settings(app_env="production", **WEAK)
    with pytest.raises(RuntimeError) as exc:
        s.validate_production_secrets()
    message = str(exc.value)
    assert "SECRET_KEY" in message and "JWT_SECRET_KEY" in message
    assert WEAK["secret_key"] not in message  # secret values are never echoed


@pytest.mark.parametrize("bad", [
    "x" * 31,                                  # too short
    "your-production-secret-" + "a" * 20,      # placeholder marker
    "DEFAULT" + secrets.token_hex(20),         # marker, case-insensitive
    "my-secret-key-" + secrets.token_hex(20),  # marker
])
def test_production_rejects_each_weak_pattern(bad):
    s = Settings(app_env="production", secret_key=secrets.token_urlsafe(48), jwt_secret_key=bad)
    with pytest.raises(RuntimeError):
        s.validate_production_secrets()


def test_production_accepts_strong_secrets():
    s = Settings(
        app_env="Production",
        secret_key=secrets.token_urlsafe(48),
        jwt_secret_key=secrets.token_urlsafe(48),
    )
    s.validate_production_secrets()  # does not raise


def test_non_production_allows_weak_secrets():
    Settings(app_env="development", **WEAK).validate_production_secrets()


def test_docs_disabled_in_production_unless_debug():
    assert Settings(app_env="production", debug=False).docs_enabled is False
    assert Settings(app_env="production", debug=True).docs_enabled is True
    assert Settings(app_env="development", debug=False).docs_enabled is True


def test_lifespan_startup_fails_with_weak_production_secrets(monkeypatch):
    monkeypatch.setattr(main_module.settings, "app_env", "production")
    monkeypatch.setattr(main_module.settings, "secret_key", WEAK["secret_key"])
    monkeypatch.setattr(main_module.settings, "jwt_secret_key", WEAK["jwt_secret_key"])
    with pytest.raises(RuntimeError, match="weak secrets"):
        with TestClient(main_module.app):
            pass


def test_cors_preflight_uses_explicit_methods_and_headers(client):
    resp = client.options("/api/auth/me", headers={
        "Origin": "http://localhost:3000",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Authorization, Content-Type",
    })
    assert resp.status_code == 200
    allow_methods = resp.headers["access-control-allow-methods"]
    assert "*" not in allow_methods and "POST" in allow_methods
    assert "*" not in resp.headers["access-control-allow-headers"]

    rejected = client.options("/api/auth/me", headers={
        "Origin": "http://localhost:3000",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "X-Evil-Header",
    })
    assert rejected.status_code == 400


# ── 2. Logout revokes the access token (and refresh token) ──────────────────

def test_tokens_carry_unique_jti(user_and_tokens):
    _, tokens = user_and_tokens
    access = jose_jwt.get_unverified_claims(tokens.access_token)
    refresh = jose_jwt.get_unverified_claims(tokens.refresh_token)
    assert access["jti"] and refresh["jti"] and access["jti"] != refresh["jti"]


def test_logout_revokes_access_and_refresh_tokens(client, user_and_tokens, sync_engine):
    user, tokens = user_and_tokens
    headers = _bearer(tokens.access_token)

    assert client.get("/api/auth/me", headers=headers).status_code == 200

    out = client.post("/api/auth/logout", headers=headers, json={"refresh_token": tokens.refresh_token})
    assert out.status_code == 200, out.text
    assert out.json()["refresh_token_revoked"] is True

    after = client.get("/api/auth/me", headers=headers)
    assert after.status_code == 401
    assert after.json()["detail"] == "Token has been revoked"

    refresh = client.post("/api/auth/refresh", json={"refresh_token": tokens.refresh_token})
    assert refresh.status_code == 401

    # Logout is in the persistent audit ledger
    with Session(sync_engine) as s:
        blocks = s.scalars(
            select(LedgerBlock).where(
                LedgerBlock.action_type == "user_logout",
                LedgerBlock.resource_id == str(user.id),
            )
        ).all()
    assert len(blocks) == 1


def test_logout_ignores_someone_elses_refresh_token(client, user_and_tokens, sync_engine):
    _, mine = user_and_tokens
    _, theirs = make_user_and_tokens("analyst")
    out = client.post("/api/auth/logout", headers=_bearer(mine.access_token),
                      json={"refresh_token": theirs.refresh_token})
    assert out.status_code == 200
    assert out.json()["refresh_token_revoked"] is False
    # Their refresh token still works
    assert client.post("/api/auth/refresh", json={"refresh_token": theirs.refresh_token}).status_code == 200


# ── 3. Disabled / deleted users are rejected immediately ────────────────────

def test_deactivated_user_token_rejected_immediately(client, user_and_tokens, sync_engine):
    user, tokens = user_and_tokens
    headers = _bearer(tokens.access_token)
    assert client.get("/api/auth/me", headers=headers).status_code == 200
    assert client.get("/api/incidents/", headers=headers).status_code == 200

    with Session(sync_engine) as s:
        s.get(User, user.id).is_active = False
        s.commit()

    for path in ("/api/auth/me", "/api/incidents/", "/api/ledger/verify"):
        resp = client.get(path, headers=headers)
        assert resp.status_code == 401, (path, resp.text)
    assert client.post("/api/auth/refresh", json={"refresh_token": tokens.refresh_token}).status_code == 401


def test_deleted_user_token_rejected(client, user_and_tokens, sync_engine):
    user, tokens = user_and_tokens
    with Session(sync_engine) as s:
        s.delete(s.get(User, user.id))
        s.commit()
    assert client.get("/api/auth/me", headers=_bearer(tokens.access_token)).status_code == 401


def test_role_comes_from_database_not_stale_token(client, sync_engine):
    """An admin demoted in the DB loses admin access with their existing token."""
    admin, tokens = make_user_and_tokens("admin")
    headers = _bearer(tokens.access_token)
    assert client.get("/api/admin/stats", headers=headers).status_code == 200

    with Session(sync_engine) as s:
        from app.models.user import UserRole
        s.get(User, admin.id).role = UserRole.ANALYST
        s.commit()
    assert client.get("/api/admin/stats", headers=headers).status_code == 403


# ── 4. Refresh via JSON body, with rotation ─────────────────────────────────

def test_refresh_with_json_body_rotates_tokens(client, user_and_tokens):
    _, tokens = user_and_tokens

    first = client.post("/api/auth/refresh", json={"refresh_token": tokens.refresh_token})
    assert first.status_code == 200, first.text
    new = first.json()
    assert new["access_token"] != tokens.access_token
    assert new["refresh_token"] != tokens.refresh_token
    assert client.get("/api/auth/me", headers=_bearer(new["access_token"])).status_code == 200

    # The used refresh token is revoked (no replay)...
    replay = client.post("/api/auth/refresh", json={"refresh_token": tokens.refresh_token})
    assert replay.status_code == 401
    assert replay.json()["detail"] == "Token has been revoked"

    # ...while the rotated one works — here via the legacy query param fallback.
    legacy = client.post("/api/auth/refresh", params={"refresh_token": new["refresh_token"]})
    assert legacy.status_code == 200, legacy.text


def test_refresh_rejects_missing_or_access_token(client, user_and_tokens):
    _, tokens = user_and_tokens
    assert client.post("/api/auth/refresh", json={}).status_code == 422
    assert client.post("/api/auth/refresh").status_code == 422
    # An access token is not a refresh token
    assert client.post("/api/auth/refresh", json={"refresh_token": tokens.access_token}).status_code == 401


def test_revocation_uses_in_memory_fallback_when_redis_is_down(client, user_and_tokens):
    _, tokens = user_and_tokens
    client.post("/api/auth/logout", headers=_bearer(tokens.access_token))
    assert revocation_store.circuit.available() is False  # Redis unreachable -> circuit open
    assert client.get("/api/auth/me", headers=_bearer(tokens.access_token)).status_code == 401


# ── 5. Rate limiting ────────────────────────────────────────────────────────

@pytest.fixture
def limiter():
    saved = (rate_limiter.enabled, rate_limiter.global_limit, rate_limiter.sensitive_limit)
    rate_limiter.reset()
    rate_limiter.enabled = True
    try:
        yield rate_limiter
    finally:
        rate_limiter.enabled, rate_limiter.global_limit, rate_limiter.sensitive_limit = saved
        rate_limiter.reset()


def test_login_rate_limit_returns_429_with_retry_after(client, limiter):
    assert limiter.sensitive_limit == 10
    creds = {"username": "nobody@contexta.io", "password": "wrong-password"}

    for i in range(10):
        resp = client.post("/api/auth/login", data=creds)
        assert resp.status_code == 401, (i, resp.status_code)

    blocked = client.post("/api/auth/login", data=creds)
    assert blocked.status_code == 429
    retry_after = int(blocked.headers["Retry-After"])
    assert 1 <= retry_after <= 60
    assert blocked.json()["detail"] == "Too Many Requests"

    # The strict bucket is per endpoint: other API routes are still allowed.
    assert client.get("/api/risks/top10/public").status_code == 200
    # Fell back to the in-memory store because Redis is unreachable.
    assert limiter.circuit.available() is False


def test_global_api_rate_limit(client, limiter):
    limiter.global_limit = 5
    for _ in range(5):
        assert client.get("/api/risks/top10/public").status_code == 200
    blocked = client.get("/api/risks/top10/public")
    assert blocked.status_code == 429
    assert "Retry-After" in blocked.headers

    # Non-API paths and CORS preflights are never limited
    assert client.get("/health").status_code == 200
    preflight = client.options("/api/risks/top10/public", headers={
        "Origin": "http://localhost:3000", "Access-Control-Request-Method": "GET",
    })
    assert preflight.status_code == 200


def test_rate_limit_can_be_disabled_and_reset(client, limiter):
    limiter.global_limit = 1
    assert client.get("/api/risks/top10/public").status_code == 200
    assert client.get("/api/risks/top10/public").status_code == 429
    limiter.reset()
    assert client.get("/api/risks/top10/public").status_code == 200
    limiter.enabled = False
    for _ in range(3):
        assert client.get("/api/risks/top10/public").status_code == 200


def test_sensitive_route_matching():
    assert _match_sensitive("POST", "/api/auth/login") == "auth_login"
    assert _match_sensitive("POST", "/api/auth/login/") == "auth_login"
    assert _match_sensitive("POST", "/api/auth/register") == "auth_register"
    assert _match_sensitive("POST", "/api/agents/analyze/demo") == "agents_analyze"
    assert _match_sensitive("POST", "/api/agents/analyze/0b8c-uuid") == "agents_analyze"
    assert _match_sensitive("GET", "/api/auth/login") is None
    assert _match_sensitive("POST", "/api/auth/logout") is None
    assert _match_sensitive("POST", "/api/agents/query") is None


# ── agents.py ledger persistence ────────────────────────────────────────────

def test_agent_query_is_recorded_in_persistent_ledger(client, user_and_tokens, sync_engine, monkeypatch):
    class _StubAgent:
        async def analyze(self, incident_data, context=None):
            return {"summary": "stub"}

    class _StubOrchestrator:
        agents = {"analyst": _StubAgent()}

    monkeypatch.setattr("app.api.routes.agents.get_orchestrator", lambda: _StubOrchestrator())
    user, tokens = user_and_tokens

    resp = client.post("/api/agents/query", headers=_bearer(tokens.access_token),
                       params={"agent_type": "analyst", "query": "what happened?"})
    assert resp.status_code == 200, resp.text

    with Session(sync_engine) as s:
        block = s.scalars(
            select(LedgerBlock).where(LedgerBlock.action_type == "agent_invoked",
                                      LedgerBlock.actor == str(user.id))
        ).one()
    assert block.resource_id == "analyst"

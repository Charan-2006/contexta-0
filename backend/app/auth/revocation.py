"""
Contexta Backend - JWT revocation list.

Revoked token ids (``jti``) are stored until the token would have expired anyway:

- Redis (when reachable): ``SETEX revoked_jti:<jti> <ttl> 1`` — shared by all workers.
- In-memory dict with expiry timestamps — always written too, so revocations
  made while Redis was down are still honoured by this process, and lookups
  keep working if Redis goes away later.

Note: the in-memory store is per process. With several workers and no Redis, a
revocation is only enforced by the worker that handled the logout/refresh.
"""

import threading
import time
from typing import Dict, Optional

import structlog

from app.utils.redis_client import RedisCircuit, get_sync_redis

logger = structlog.get_logger()

KEY_PREFIX = "revoked_jti:"


class RevocationStore:
    def __init__(self):
        self._memory: Dict[str, float] = {}  # jti -> expires_at (epoch seconds)
        self._lock = threading.Lock()
        self.circuit = RedisCircuit("jwt-revocation")

    # ── public API ──────────────────────────────────────────────────────────

    def revoke(self, jti: Optional[str], ttl_seconds: float) -> None:
        """Revoke ``jti`` for ``ttl_seconds`` (at least 1s)."""
        if not jti:
            return
        ttl = max(int(ttl_seconds) + 1, 1)
        with self._lock:
            self._memory[jti] = time.time() + ttl
            self._purge_expired_locked()

        if self.circuit.available():
            try:
                get_sync_redis().setex(f"{KEY_PREFIX}{jti}", ttl, 1)
                self.circuit.record_success()
            except Exception as exc:  # redis down / timeout / misconfigured
                self.circuit.record_failure(exc)

    def is_revoked(self, jti: Optional[str]) -> bool:
        if not jti:
            return False
        with self._lock:
            expires_at = self._memory.get(jti)
            if expires_at is not None:
                if expires_at > time.time():
                    return True
                self._memory.pop(jti, None)

        if self.circuit.available():
            try:
                revoked = bool(get_sync_redis().exists(f"{KEY_PREFIX}{jti}"))
                self.circuit.record_success()
                return revoked
            except Exception as exc:
                self.circuit.record_failure(exc)
        return False

    def reset(self) -> None:
        """Clear the in-memory store and the circuit state (tests)."""
        with self._lock:
            self._memory.clear()
        self.circuit.reset()

    # ── internals ───────────────────────────────────────────────────────────

    def _purge_expired_locked(self) -> None:
        if len(self._memory) < 1024:
            return
        now = time.time()
        for key in [k for k, exp in self._memory.items() if exp <= now]:
            self._memory.pop(key, None)


revocation_store = RevocationStore()


def revoke_jti(jti: Optional[str], ttl_seconds: float) -> None:
    revocation_store.revoke(jti, ttl_seconds)


def is_jti_revoked(jti: Optional[str]) -> bool:
    return revocation_store.is_revoked(jti)

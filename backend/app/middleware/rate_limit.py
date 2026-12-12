"""
Contexta Backend - Sliding-window rate limiting.

Limits (per client IP, 60-second sliding window):

- every ``/api/*`` request:            ``settings.rate_limit_per_minute`` (default 100)
- ``POST /api/auth/login``,
  ``POST /api/auth/register``,
  ``POST /api/agents/analyze/*``:     ``settings.rate_limit_sensitive_per_minute`` (default 10),
                                       counted per endpoint, *in addition to* the global limit

Storage: Redis sorted sets when reachable (shared across workers), otherwise an
in-memory log per process. Exceeding a limit returns ``429 Too Many Requests``
with a ``Retry-After`` header. CORS preflight (``OPTIONS``) is never limited.

The client key is the socket peer address. Behind a reverse proxy, run uvicorn
with ``--proxy-headers --forwarded-allow-ips=<proxy>`` so that address is the
real client; ``X-Forwarded-For`` is deliberately not trusted here.
"""

import json
import math
import threading
import time
import uuid
from collections import deque
from typing import Deque, Dict, List, Optional, Tuple

import structlog

from app.config import get_settings
from app.utils.redis_client import RedisCircuit, get_async_redis

logger = structlog.get_logger()

WINDOW_SECONDS = 60.0

# (method, path prefix, rule name); a prefix ending in "/" matches sub-paths.
SENSITIVE_RULES: List[Tuple[str, str, str]] = [
    ("POST", "/api/auth/login", "auth_login"),
    ("POST", "/api/auth/register", "auth_register"),
    ("POST", "/api/agents/analyze/", "agents_analyze"),
]


def _match_sensitive(method: str, path: str) -> Optional[str]:
    normalized = path.rstrip("/") or "/"
    for rule_method, prefix, name in SENSITIVE_RULES:
        if method != rule_method:
            continue
        if prefix.endswith("/"):
            if path.startswith(prefix):
                return name
        elif normalized == prefix:
            return name
    return None


class SlidingWindowLimiter:
    """Sliding-window log limiter with Redis + in-memory fallback."""

    def __init__(self):
        settings = get_settings()
        self.enabled: bool = settings.rate_limit_enabled
        self.global_limit: int = settings.rate_limit_per_minute
        self.sensitive_limit: int = settings.rate_limit_sensitive_per_minute
        self.circuit = RedisCircuit("rate-limit")
        self._memory: Dict[str, Deque[float]] = {}
        self._lock = threading.Lock()
        self._namespace = "ratelimit"

    def reset(self) -> None:
        """Forget all counters (tests). Rotates the Redis key namespace too."""
        with self._lock:
            self._memory.clear()
        self._namespace = f"ratelimit:{uuid.uuid4().hex[:8]}"
        self.circuit.reset()

    async def hit(self, key: str, limit: int) -> Tuple[bool, int]:
        """
        Record one request for ``key``.

        Returns ``(allowed, retry_after_seconds)``. Rejected requests are not
        counted, so a client that backs off regains capacity as the window slides.
        """
        if limit <= 0:
            return True, 0
        if self.circuit.available():
            try:
                result = await self._hit_redis(key, limit)
                self.circuit.record_success()
                return result
            except Exception as exc:
                self.circuit.record_failure(exc)
        return self._hit_memory(key, limit)

    # ── backends ────────────────────────────────────────────────────────────

    def _hit_memory(self, key: str, limit: int) -> Tuple[bool, int]:
        now = time.monotonic()
        with self._lock:
            log = self._memory.setdefault(key, deque())
            cutoff = now - WINDOW_SECONDS
            while log and log[0] <= cutoff:
                log.popleft()
            if len(log) >= limit:
                return False, max(1, math.ceil(log[0] + WINDOW_SECONDS - now))
            log.append(now)
            return True, 0

    async def _hit_redis(self, key: str, limit: int) -> Tuple[bool, int]:
        client = get_async_redis()
        redis_key = f"{self._namespace}:{key}"
        now = time.time()
        member = f"{now:.6f}:{uuid.uuid4().hex[:8]}"

        async with client.pipeline(transaction=True) as pipe:
            pipe.zremrangebyscore(redis_key, 0, now - WINDOW_SECONDS)
            pipe.zadd(redis_key, {member: now})
            pipe.zcard(redis_key)
            pipe.zrange(redis_key, 0, 0, withscores=True)
            pipe.expire(redis_key, int(WINDOW_SECONDS) + 1)
            _, _, count, oldest, _ = await pipe.execute()

        if count > limit:
            await client.zrem(redis_key, member)  # rejected requests don't count
            oldest_score = oldest[0][1] if oldest else now
            return False, max(1, math.ceil(oldest_score + WINDOW_SECONDS - now))
        return True, 0


rate_limiter = SlidingWindowLimiter()


class RateLimitMiddleware:
    """Pure-ASGI middleware applying :data:`rate_limiter` to ``/api/*``."""

    def __init__(self, app, limiter: SlidingWindowLimiter = rate_limiter):
        self.app = app
        self.limiter = limiter

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or not self.limiter.enabled:
            return await self.app(scope, receive, send)

        path: str = scope.get("path", "")
        method: str = scope.get("method", "GET").upper()
        if not path.startswith("/api/") or method == "OPTIONS":
            return await self.app(scope, receive, send)

        client = scope.get("client")
        client_id = client[0] if client else "unknown"

        checks = []
        rule = _match_sensitive(method, path)
        if rule:
            checks.append((f"{rule}:{client_id}", self.limiter.sensitive_limit, rule))
        checks.append((f"global:{client_id}", self.limiter.global_limit, "global"))

        for key, limit, name in checks:
            allowed, retry_after = await self.limiter.hit(key, limit)
            if not allowed:
                logger.warning(
                    "Rate limit exceeded", rule=name, client=client_id, path=path,
                    limit=limit, retry_after=retry_after,
                )
                return await self._reject(send, limit, retry_after)

        return await self.app(scope, receive, send)

    @staticmethod
    async def _reject(send, limit: int, retry_after: int) -> None:
        body = json.dumps({
            "detail": "Too Many Requests",
            "retry_after": retry_after,
        }).encode()
        await send({
            "type": "http.response.start",
            "status": 429,
            "headers": [
                (b"content-type", b"application/json"),
                (b"content-length", str(len(body)).encode()),
                (b"retry-after", str(retry_after).encode()),
                (b"x-ratelimit-limit", str(limit).encode()),
                (b"x-ratelimit-remaining", b"0"),
            ],
        })
        await send({"type": "http.response.body", "body": body})

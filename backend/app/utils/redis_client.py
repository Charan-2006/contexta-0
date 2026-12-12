"""
Contexta Backend - Optional Redis access with a circuit breaker.

Redis is optional at runtime. Callers ask for a client; if Redis is unreachable
the first failure "opens" the circuit for ``RETRY_AFTER_SECONDS`` and callers
use their in-memory fallback during that window, so an offline Redis costs at
most one short connect timeout per window instead of one per request.
"""

import asyncio
import threading
import time
from typing import Dict, Optional

import structlog

from app.config import get_settings

logger = structlog.get_logger()

CONNECT_TIMEOUT_SECONDS = 0.25
RETRY_AFTER_SECONDS = 30.0


class RedisCircuit:
    """Tracks whether Redis is currently considered available."""

    def __init__(self, name: str):
        self.name = name
        self._open_until = 0.0
        self._lock = threading.Lock()
        self._warned = False

    def available(self) -> bool:
        return time.monotonic() >= self._open_until

    def record_failure(self, error: Exception) -> None:
        with self._lock:
            self._open_until = time.monotonic() + RETRY_AFTER_SECONDS
            if not self._warned:
                logger.warning(
                    "Redis unavailable; using in-memory fallback",
                    component=self.name,
                    error=str(error),
                    retry_in_seconds=RETRY_AFTER_SECONDS,
                )
                self._warned = True

    def record_success(self) -> None:
        if self._warned:
            logger.info("Redis reachable again", component=self.name)
        self._warned = False
        self._open_until = 0.0

    def reset(self) -> None:
        self._open_until = 0.0
        self._warned = False


_sync_client = None
_async_clients: Dict[int, object] = {}


def get_sync_redis():
    """Shared synchronous Redis client (lazy; connection is made on first command)."""
    global _sync_client
    if _sync_client is None:
        import redis

        _sync_client = redis.Redis.from_url(
            get_settings().redis_url,
            socket_connect_timeout=CONNECT_TIMEOUT_SECONDS,
            socket_timeout=CONNECT_TIMEOUT_SECONDS,
        )
    return _sync_client


def get_async_redis():
    """
    Async Redis client for the *current* event loop.

    redis.asyncio connections are bound to the loop that created them, so one
    client is kept per running loop.
    """
    import redis.asyncio as aioredis

    loop_id = id(asyncio.get_running_loop())
    client = _async_clients.get(loop_id)
    if client is None:
        client = aioredis.from_url(
            get_settings().redis_url,
            socket_connect_timeout=CONNECT_TIMEOUT_SECONDS,
            socket_timeout=CONNECT_TIMEOUT_SECONDS,
        )
        _async_clients[loop_id] = client
    return client

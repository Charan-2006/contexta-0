"""
Contexta Backend - Request Correlation, Security Headers & Prometheus Metrics.

Provides:
- ObservabilityMiddleware:
  * Reads valid incoming X-Request-ID (or generates a uuid4 hex ID)
  * Binds request_id into structlog.contextvars for correlated structured logs
  * Injects X-Request-ID and baseline HTTP security headers onto every response
  * Records thread-safe per-route request counts and duration totals
- render_prometheus_metrics():
  * Formats request, duration, and ML prediction counters as Prometheus text/plain 0.0.4
"""

from collections import defaultdict
import re
import threading
import time
from typing import Dict, Tuple
import uuid

from starlette.datastructures import Headers, MutableHeaders
import structlog

_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")

SECURITY_HEADERS: Tuple[Tuple[str, str], ...] = (
    ("X-Content-Type-Options", "nosniff"),
    ("X-Frame-Options", "DENY"),
    ("Referrer-Policy", "strict-origin-when-cross-origin"),
)


class _MetricsStore:
    """Thread-safe in-process HTTP metrics registry."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.request_counts: Dict[Tuple[str, str, str], int] = defaultdict(int)
        self.duration_sums: Dict[Tuple[str, str], float] = defaultdict(float)
        self.duration_counts: Dict[Tuple[str, str], int] = defaultdict(int)

    def record(self, method: str, route: str, status_code: str, duration_s: float) -> None:
        with self._lock:
            self.request_counts[(method, route, status_code)] += 1
            self.duration_sums[(method, route)] += duration_s
            self.duration_counts[(method, route)] += 1

    def snapshot(self):
        with self._lock:
            return (
                dict(self.request_counts),
                dict(self.duration_sums),
                dict(self.duration_counts),
            )

    def reset(self) -> None:
        with self._lock:
            self.request_counts.clear()
            self.duration_sums.clear()
            self.duration_counts.clear()


metrics_store = _MetricsStore()


def _resolve_request_id(headers: Headers) -> str:
    raw = (headers.get("x-request-id") or "").strip()
    if raw and _REQUEST_ID_RE.match(raw):
        return raw
    return uuid.uuid4().hex


def _escape_label(value: str) -> str:
    return value.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


class ObservabilityMiddleware:
    """Pure-ASGI middleware for request correlation, security headers, and metrics."""

    def __init__(self, app, store: _MetricsStore = metrics_store) -> None:
        self.app = app
        self.store = store

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = Headers(scope=scope)
        request_id = _resolve_request_id(headers)
        method = str(scope.get("method", "GET")).upper()
        start = time.perf_counter()
        status_code = "500"

        structlog.contextvars.clear_contextvars()
        structlog.contextvars.bind_contextvars(request_id=request_id)

        async def send_wrapper(message) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = str(message.get("status", 200))
                resp_headers = MutableHeaders(scope=message)
                resp_headers["X-Request-ID"] = request_id
                for name, value in SECURITY_HEADERS:
                    resp_headers.setdefault(name, value)
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        finally:
            elapsed = max(0.0, time.perf_counter() - start)
            route = scope.get("route")
            route_path = getattr(route, "path", None) or "__unmatched__"
            self.store.record(method, str(route_path), status_code, elapsed)
            structlog.contextvars.clear_contextvars()


def render_prometheus_metrics() -> str:
    """Render in-process metrics in Prometheus text exposition format (version=0.0.4)."""
    req_counts, dur_sums, dur_counts = metrics_store.snapshot()

    lines = [
        "# HELP contexta_http_requests_total Total HTTP requests processed by route and status.",
        "# TYPE contexta_http_requests_total counter",
    ]
    for (method, route, status_code), count in sorted(req_counts.items()):
        lines.append(
            f'contexta_http_requests_total{{method="{_escape_label(method)}",'
            f'route="{_escape_label(route)}",status="{_escape_label(status_code)}"}} {count}'
        )

    lines.extend([
        "# HELP contexta_http_request_duration_seconds Total HTTP request latency and count by route.",
        "# TYPE contexta_http_request_duration_seconds summary",
    ])
    for (method, route), count in sorted(dur_counts.items()):
        total_s = dur_sums.get((method, route), 0.0)
        labels = f'method="{_escape_label(method)}",route="{_escape_label(route)}"'
        lines.append(f"contexta_http_request_duration_seconds_sum{{{labels}}} {total_s:.6f}")
        lines.append(f"contexta_http_request_duration_seconds_count{{{labels}}} {count}")

    lines.extend([
        "# HELP contexta_ml_predictions_total Total ML predictions served since startup.",
        "# TYPE contexta_ml_predictions_total counter",
    ])
    ml_counts: Dict[str, int] = {}
    try:
        from app.services.ml_service import get_ml_service

        telemetry = get_ml_service().get_health_telemetry()
        raw_counts = telemetry.get("predictions_by_endpoint") or {}
        if isinstance(raw_counts, dict):
            ml_counts = {str(k): int(v) for k, v in raw_counts.items()}
    except Exception:
        ml_counts = {}

    if ml_counts:
        for endpoint, count in sorted(ml_counts.items()):
            lines.append(
                f'contexta_ml_predictions_total{{endpoint="{_escape_label(endpoint)}"}} {count}'
            )
    else:
        lines.append('contexta_ml_predictions_total{endpoint="all"} 0')

    return "\n".join(lines) + "\n"

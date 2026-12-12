"""
Contexta Backend - SOAR containment connectors.

Real HTTP dispatchers (``httpx.AsyncClient``) for playbook actions:

=============  =====================  ===================================
action         setting                request
=============  =====================  ===================================
notify         ``soar_webhook_url``   POST structured alert JSON
block_ip       ``firewall_api_url``   POST {"action": "block", "cidr": ...}
isolate_host   ``edr_api_url``        POST {"action": "isolate", "host": ...}
=============  =====================  ===================================

Rules:

- Targets are validated *before* anything is sent (``ValueError`` on an invalid
  IP/CIDR or hostname) — :func:`preview_action` is used to build the approval
  preview, so an invalid target fails the execution instead of being approved.
- If the action's URL is not configured, or the action has no connector at all,
  the result is an explicit dry run: ``mode="dry_run"``, ``dispatched=False``
  and a ``reason``. Nothing is simulated: there are no sleeps and no fake
  success outputs.
- A configured connector that errors (network failure, non-2xx) raises
  :class:`ConnectorError`; the caller records the step as failed.
- Every request carries ``Authorization: Bearer <soar_api_token>`` (when set)
  and an ``Idempotency-Key`` so a retried request can't double-apply.
"""

import ipaddress
import re
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional
from urllib.parse import urlsplit

import httpx
import structlog

from app.config import get_settings

logger = structlog.get_logger()

#: Actions that change production state and therefore need human approval.
DESTRUCTIVE_ACTIONS = frozenset({"isolate_host", "block_ip", "disable_user", "revoke_sessions", "quarantine_file"})

#: action -> settings attribute holding the connector URL
CONNECTOR_SETTINGS = {
    "notify": "soar_webhook_url",
    "block_ip": "firewall_api_url",
    "isolate_host": "edr_api_url",
}

# Refuse to block ranges this broad: one bad approval could cut off everything.
MIN_PREFIX = {4: 16, 6: 48}
_HOSTNAME_RE = re.compile(r"^(?=.{1,253}$)([A-Za-z0-9](?:[A-Za-z0-9\-_]{0,61}[A-Za-z0-9])?)(\.[A-Za-z0-9](?:[A-Za-z0-9\-_]{0,61}[A-Za-z0-9])?)*$")

ROLLBACK_PLANS = {
    "block_ip": "Remove the firewall block rule for {target} (unblock).",
    "isolate_host": "Release {target} from EDR network isolation (un-isolate).",
    "disable_user": "Re-enable account {target} after credential reset.",
    "revoke_sessions": "No direct rollback; user {target} re-authenticates.",
    "quarantine_file": "Restore {target} from EDR quarantine.",
}


class ConnectorError(Exception):
    """A configured connector failed (network error or non-2xx response)."""


# Tests replace this to inject an httpx.MockTransport.
def _default_client_factory(timeout: float) -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=timeout)


client_factory: Callable[[float], httpx.AsyncClient] = _default_client_factory


# ── validation ──────────────────────────────────────────────────────────────

def validate_ip_target(value: Any) -> str:
    """
    Normalise an IP or CIDR for blocking. Raises ``ValueError`` for anything that
    is not a valid address/network, or that would be unsafe to block (unspecified,
    loopback, multicast, link-local, or broader than /16 IPv4 / /48 IPv6).
    """
    text = str(value or "").strip()
    if not text:
        raise ValueError("block_ip requires a target IP address or CIDR")
    try:
        network = ipaddress.ip_network(text, strict=False)
    except ValueError:
        raise ValueError(f"Invalid IP address or CIDR for block_ip: {text!r}")
    address = network.network_address
    if address.is_unspecified or address.is_loopback or address.is_multicast or address.is_link_local:
        raise ValueError(f"Refusing to block reserved address range {network}")
    if network.prefixlen < MIN_PREFIX[network.version]:
        raise ValueError(
            f"Refusing to block {network}: broader than /{MIN_PREFIX[network.version]} for IPv{network.version}"
        )
    return str(network) if network.num_addresses > 1 else str(address)


def validate_host_target(value: Any) -> str:
    """Hostname (RFC 1123), IP address, or asset UUID. Raises ``ValueError`` otherwise."""
    text = str(value or "").strip()
    if not text:
        raise ValueError("isolate_host requires a target host (hostname, IP or asset id)")
    try:
        return str(ipaddress.ip_address(text))
    except ValueError:
        pass
    if _HOSTNAME_RE.match(text):
        return text.lower()
    raise ValueError(f"Invalid host for isolate_host: {text!r}")


def validate_generic_target(action: str, value: Any) -> str:
    text = " ".join(str(value or "").split())
    if not text:
        raise ValueError(f"{action} requires a target")
    if len(text) > 255:
        raise ValueError(f"{action} target is too long")
    return text


VALIDATORS = {
    "block_ip": validate_ip_target,
    "isolate_host": validate_host_target,
}


def validate_target(action: str, value: Any) -> str:
    validator = VALIDATORS.get(action)
    return validator(value) if validator else validate_generic_target(action, value)


# ── preview / dispatch ──────────────────────────────────────────────────────

def _connector_url(action: str) -> Optional[str]:
    attr = CONNECTOR_SETTINGS.get(action)
    if not attr:
        return None
    url = getattr(get_settings(), attr, None)
    return url.strip() if isinstance(url, str) and url.strip() else None


def _endpoint_label(url: Optional[str]) -> Optional[str]:
    """scheme://host[:port]/path — never the query string (may hold secrets)."""
    if not url:
        return None
    parts = urlsplit(url)
    return f"{parts.scheme}://{parts.netloc}{parts.path}"


def preview_action(action: str, target: Any, context: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """
    Exactly what dispatching ``action`` would do, without doing it.
    Raises ``ValueError`` if the target is invalid.
    """
    normalized = validate_target(action, target) if action in DESTRUCTIVE_ACTIONS or action in VALIDATORS else (
        str(target) if target is not None else None
    )
    url = _connector_url(action)
    return {
        "action": action,
        "target": normalized,
        "connector": CONNECTOR_SETTINGS.get(action),
        "endpoint": _endpoint_label(url),
        "mode": "live" if url else "dry_run",
        "will_dispatch": bool(url),
        "rollback_plan": ROLLBACK_PLANS.get(action, "No automated rollback.").format(target=normalized),
        "destructive": action in DESTRUCTIVE_ACTIONS,
    }


def _payload(action: str, target: Optional[str], context: Dict[str, Any]) -> Dict[str, Any]:
    base = {
        "source": "contexta",
        "execution_id": context.get("execution_id"),
        "incident_id": context.get("incident_id"),
        "playbook": context.get("playbook_name"),
        "step": context.get("step_name"),
        "requested_by": context.get("requested_by"),
        "approved_by": context.get("approved_by"),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    if action == "block_ip":
        return {**base, "action": "block", "cidr": target, "direction": "inbound",
                "reason": context.get("reason") or "Contexta playbook containment"}
    if action == "isolate_host":
        return {**base, "action": "isolate", "host": target, "asset_id": context.get("asset_id")}
    if action == "notify":
        return {**base, "event": "contexta.playbook.notify", "severity": context.get("severity"),
                "message": context.get("message") or f"Playbook step '{context.get('step_name')}' executed",
                "channels": context.get("channels") or [], "recipients": context.get("recipients") or []}
    return {**base, "action": action, "target": target}


async def dispatch_action(action: str, target: Any, context: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """
    Perform ``action``. Live when a connector URL is configured, otherwise a
    transparent dry run. Raises ``ValueError`` (invalid target) or
    :class:`ConnectorError` (configured connector failed).
    """
    context = context or {}
    preview = preview_action(action, target, context)
    url = _connector_url(action)
    result: Dict[str, Any] = {
        "action": action,
        "target": preview["target"],
        "connector": preview["connector"],
        "endpoint": preview["endpoint"],
    }

    if not url:
        result.update({
            "mode": "dry_run",
            "dispatched": False,
            "reason": "connector_url_not_configured" if action in CONNECTOR_SETTINGS else "no_connector_for_action",
            "would_send": _payload(action, preview["target"], context),
        })
        logger.info("Playbook action dry run", action=action, target=preview["target"], reason=result["reason"])
        return result

    settings = get_settings()
    headers = {"Content-Type": "application/json"}
    if settings.soar_api_token:
        headers["Authorization"] = f"Bearer {settings.soar_api_token}"
    if context.get("idempotency_key"):
        headers["Idempotency-Key"] = str(context["idempotency_key"])

    payload = _payload(action, preview["target"], context)
    try:
        async with client_factory(float(settings.soar_request_timeout_seconds or 10.0)) as client:
            response = await client.post(url, json=payload, headers=headers)
    except httpx.HTTPError as e:
        raise ConnectorError(f"{action} connector request failed: {type(e).__name__}: {e}") from e

    if not (200 <= response.status_code < 300):
        raise ConnectorError(
            f"{action} connector returned HTTP {response.status_code}: {response.text[:300]}"
        )

    try:
        body: Any = response.json()
    except ValueError:
        body = response.text[:500]
    result.update({
        "mode": "live",
        "dispatched": True,
        "status_code": response.status_code,
        "response": body,
    })
    logger.info("Playbook action dispatched", action=action, target=preview["target"],
                endpoint=preview["endpoint"], status_code=response.status_code)
    return result


def configured_connectors() -> List[Dict[str, Any]]:
    """Which connectors are live vs dry-run (for status displays)."""
    return [
        {"action": action, "setting": attr, "configured": bool(_connector_url(action)),
         "endpoint": _endpoint_label(_connector_url(action))}
        for action, attr in CONNECTOR_SETTINGS.items()
    ]

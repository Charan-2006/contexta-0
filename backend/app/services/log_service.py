"""
Contexta Backend - Security Log Service

Handles SIEM event normalization, asset IP correlation, persistence,
paginated filtering, and real database statistics for security_logs.
"""

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple, Union
from uuid import UUID
import structlog
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.asset import Asset
from app.models.log import LogCategory, LogSeverity, SecurityLog

logger = structlog.get_logger()

_CATEGORY_ALIASES = {
    "login_failure": LogCategory.LOGIN_FAILURE,
    "failed_login": LogCategory.LOGIN_FAILURE,
    "auth_failure": LogCategory.LOGIN_FAILURE,
    "authentication_failure": LogCategory.LOGIN_FAILURE,
    "port_scan": LogCategory.PORT_SCAN,
    "scan": LogCategory.PORT_SCAN,
    "malware_alert": LogCategory.MALWARE_ALERT,
    "malware": LogCategory.MALWARE_ALERT,
    "ransomware": LogCategory.MALWARE_ALERT,
    "privilege_escalation": LogCategory.PRIVILEGE_ESCALATION,
    "privesc": LogCategory.PRIVILEGE_ESCALATION,
    "data_exfiltration": LogCategory.DATA_EXFILTRATION,
    "exfiltration": LogCategory.DATA_EXFILTRATION,
    "brute_force": LogCategory.BRUTE_FORCE,
    "bruteforce": LogCategory.BRUTE_FORCE,
    "anomaly": LogCategory.ANOMALY,
}

_SEVERITY_ALIASES = {
    "critical": LogSeverity.CRITICAL,
    "crit": LogSeverity.CRITICAL,
    "high": LogSeverity.HIGH,
    "error": LogSeverity.HIGH,
    "err": LogSeverity.HIGH,
    "medium": LogSeverity.MEDIUM,
    "med": LogSeverity.MEDIUM,
    "warning": LogSeverity.MEDIUM,
    "warn": LogSeverity.MEDIUM,
    "low": LogSeverity.LOW,
    "info": LogSeverity.INFO,
    "informational": LogSeverity.INFO,
    "debug": LogSeverity.INFO,
}


def _parse_uuid(value: Any) -> Optional[UUID]:
    """Safely parse a UUID value, returning None if missing or invalid."""
    if value is None:
        return None
    if isinstance(value, UUID):
        return value
    try:
        return UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        return None


def _parse_timestamp(value: Any) -> datetime:
    """Parse an incoming datetime or ISO-8601 string to naive UTC datetime."""
    if isinstance(value, datetime):
        if value.tzinfo is not None:
            return value.astimezone(timezone.utc).replace(tzinfo=None)
        return value
    if isinstance(value, str) and value.strip():
        text = value.strip()
        if text.endswith("Z"):
            text = text[:-1] + "+00:00"
        try:
            dt = datetime.fromisoformat(text)
            if dt.tzinfo is not None:
                return dt.astimezone(timezone.utc).replace(tzinfo=None)
            return dt
        except ValueError:
            pass
    return datetime.utcnow()


def _normalize_category(value: Any) -> LogCategory:
    """Normalize category/event_type values onto LogCategory."""
    if isinstance(value, LogCategory):
        return value
    if isinstance(value, str) and value.strip():
        key = value.strip().lower().replace("-", "_").replace(" ", "_")
        if key in _CATEGORY_ALIASES:
            return _CATEGORY_ALIASES[key]
        try:
            return LogCategory(key)
        except ValueError:
            for alias, cat in _CATEGORY_ALIASES.items():
                if alias in key:
                    return cat
    return LogCategory.ANOMALY


def _normalize_severity(value: Any) -> LogSeverity:
    """Normalize severity values onto LogSeverity."""
    if isinstance(value, LogSeverity):
        return value
    if isinstance(value, str) and value.strip():
        key = value.strip().lower()
        if key in _SEVERITY_ALIASES:
            return _SEVERITY_ALIASES[key]
        try:
            return LogSeverity(key)
        except ValueError:
            pass
    return LogSeverity.INFO


def _safe_port(value: Any) -> Optional[int]:
    """Coerce a port number if valid TCP/UDP port range, else None."""
    if value is None or value == "":
        return None
    try:
        port = int(value)
        return port if 0 <= port <= 65535 else None
    except (ValueError, TypeError):
        return None


class LogService:
    """Service layer for ingesting, correlating, querying, and summarizing SecurityLogs."""

    def __init__(self, db: AsyncSession):
        self.db = db

    async def ingest_logs(self, entries: List[Dict[str, Any]]) -> List[SecurityLog]:
        """
        Normalize and persist a batch of SIEM security log entries.

        Automatically correlates source_ip / destination_ip against Asset.ip_address
        when asset_id is not explicitly supplied.
        """
        if not entries:
            return []

        candidate_ips = {
            ip.strip()
            for entry in entries
            for ip in (entry.get("source_ip"), entry.get("destination_ip"))
            if isinstance(ip, str) and ip.strip()
        }

        ip_to_asset: Dict[str, UUID] = {}
        if candidate_ips:
            asset_rows = await self.db.execute(
                select(Asset.id, Asset.ip_address).where(Asset.ip_address.in_(candidate_ips))
            )
            for aid, ip_addr in asset_rows.all():
                if ip_addr and ip_addr not in ip_to_asset:
                    ip_to_asset[ip_addr] = aid

        created_logs: List[SecurityLog] = []
        for entry in entries:
            source_ip = (
                entry.get("source_ip").strip()
                if isinstance(entry.get("source_ip"), str) and entry.get("source_ip").strip()
                else None
            )
            dest_ip = (
                entry.get("destination_ip").strip()
                if isinstance(entry.get("destination_ip"), str) and entry.get("destination_ip").strip()
                else None
            )

            explicit_asset_id = _parse_uuid(entry.get("asset_id"))
            matched_ip: Optional[str] = None
            asset_id = explicit_asset_id
            if asset_id is None:
                if source_ip and source_ip in ip_to_asset:
                    asset_id = ip_to_asset[source_ip]
                    matched_ip = source_ip
                elif dest_ip and dest_ip in ip_to_asset:
                    asset_id = ip_to_asset[dest_ip]
                    matched_ip = dest_ip

            raw_category = entry.get("category") or entry.get("event_type")
            category = _normalize_category(raw_category)
            severity = _normalize_severity(entry.get("severity"))
            source = str(entry.get("source") or "siem").strip()[:100] or "siem"
            username = entry.get("username") or entry.get("user_name")
            if username is not None:
                username = str(username)[:100]

            raw_payload = entry.get("raw_log")
            if raw_payload is None:
                raw_payload = entry.get("raw_data")
            if isinstance(raw_payload, dict):
                raw_log = dict(raw_payload)
            elif raw_payload is not None:
                raw_log = {"raw": raw_payload}
            else:
                raw_log = {}

            if entry.get("event_type") and "event_type" not in raw_log:
                raw_log["event_type"] = str(entry["event_type"])

            message = entry.get("message")
            if not message or not str(message).strip():
                message = f"{source}: {entry.get('event_type') or category.value} event"
            else:
                message = str(message)

            indicators = entry.get("indicators")
            if not isinstance(indicators, dict):
                indicators = {}

            is_correlated = str(entry.get("is_correlated") or ("true" if matched_ip else "false"))
            correlation_data = (
                dict(entry["correlation_data"])
                if isinstance(entry.get("correlation_data"), dict)
                else (
                    {"matched_by": "asset_ip", "matched_ip": matched_ip}
                    if matched_ip
                    else {}
                )
            )

            created_at = _parse_timestamp(entry.get("created_at") or entry.get("timestamp"))

            log = SecurityLog(
                source=source,
                category=category,
                severity=severity,
                message=message,
                source_ip=source_ip,
                destination_ip=dest_ip,
                source_port=_safe_port(entry.get("source_port")),
                destination_port=_safe_port(entry.get("destination_port")),
                username=username,
                asset_id=asset_id,
                raw_log=raw_log,
                indicators=indicators,
                is_correlated=is_correlated,
                correlation_data=correlation_data,
                created_at=created_at,
                updated_at=created_at,
            )
            created_logs.append(log)

        self.db.add_all(created_logs)
        await self.db.flush()
        logger.info("Ingested security logs", count=len(created_logs))
        return created_logs

    async def list_logs(
        self,
        limit: int = 50,
        offset: int = 0,
        severity: Optional[Union[LogSeverity, str]] = None,
        source: Optional[str] = None,
        asset_id: Optional[Union[UUID, str]] = None,
        search: Optional[str] = None,
    ) -> Tuple[List[SecurityLog], int]:
        """Return filtered, paginated SecurityLog rows ordered newest first plus total count."""
        conditions = []

        if severity is not None:
            if isinstance(severity, LogSeverity):
                conditions.append(SecurityLog.severity == severity)
            else:
                sev_key = str(severity).strip().lower()
                if sev_key not in {s.value for s in LogSeverity} and sev_key not in _SEVERITY_ALIASES:
                    return [], 0
                conditions.append(SecurityLog.severity == _normalize_severity(sev_key))

        if source is not None and source.strip():
            conditions.append(SecurityLog.source == source.strip())

        if asset_id is not None:
            parsed_asset = _parse_uuid(asset_id)
            if parsed_asset is None:
                return [], 0
            conditions.append(SecurityLog.asset_id == parsed_asset)

        if search is not None and search.strip():
            pattern = f"%{search.strip()}%"
            conditions.append(
                or_(
                    SecurityLog.message.ilike(pattern),
                    SecurityLog.source.ilike(pattern),
                    SecurityLog.source_ip.ilike(pattern),
                    SecurityLog.destination_ip.ilike(pattern),
                    SecurityLog.username.ilike(pattern),
                )
            )

        count_stmt = select(func.count(SecurityLog.id)).where(*conditions)
        total = int((await self.db.execute(count_stmt)).scalar() or 0)

        query = (
            select(SecurityLog)
            .where(*conditions)
            .order_by(SecurityLog.created_at.desc())
            .offset(offset)
            .limit(limit)
        )
        rows = list((await self.db.execute(query)).scalars().all())
        return rows, total

    async def get_log_stats(self) -> Dict[str, Any]:
        """Return real aggregated SecurityLog counts by severity, source, and last 24h."""
        total = int((await self.db.execute(select(func.count(SecurityLog.id)))).scalar() or 0)

        by_severity: Dict[str, int] = {sev.value: 0 for sev in LogSeverity}
        sev_rows = await self.db.execute(
            select(SecurityLog.severity, func.count(SecurityLog.id)).group_by(SecurityLog.severity)
        )
        for sev, cnt in sev_rows.all():
            key = sev.value if isinstance(sev, LogSeverity) else str(sev)
            by_severity[key] = int(cnt or 0)

        by_source: Dict[str, int] = {}
        src_rows = await self.db.execute(
            select(SecurityLog.source, func.count(SecurityLog.id)).group_by(SecurityLog.source)
        )
        for src, cnt in src_rows.all():
            if src:
                by_source[str(src)] = int(cnt or 0)

        cutoff = datetime.utcnow() - timedelta(hours=24)
        recent_24h = int(
            (
                await self.db.execute(
                    select(func.count(SecurityLog.id)).where(SecurityLog.created_at >= cutoff)
                )
            ).scalar()
            or 0
        )

        return {
            "total": total,
            "by_severity": by_severity,
            "by_source": by_source,
            "recent_24h": recent_24h,
        }

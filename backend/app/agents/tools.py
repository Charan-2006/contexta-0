"""
Contexta Backend - Read-only SOC investigation tools for the agent DAG.

``SOCInvestigationToolkit`` gives agents evidence from the database and the
digital twin. Every method:

- is **read-only** (SELECTs and in-memory graph traversal; twin hydration is
  done with ``generate_default_edges=False`` so nothing is written),
- returns plain JSON-safe dicts with a ``ref`` id (``"tool:<n>"``),
- appends ``{ref, tool, input, record_count, summary, ok}`` to ``call_log`` so
  every ``evidence_ref`` an agent cites can be audited,
- never raises: failures are logged in ``call_log`` with ``ok: False`` and an
  empty result is returned, so one bad lookup can't break the DAG.

Stage 2 of the DAG runs two agents concurrently on one ``AsyncSession``, which
SQLAlchemy does not allow, so all queries are serialised behind ``self._lock``.
"""

import asyncio
import re
import uuid
from typing import Any, Dict, List, Optional

import structlog
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.asset import Asset
from app.models.cve import CVE
from app.models.log import SecurityLog
from app.models.risk import Risk

logger = structlog.get_logger()

CVE_RE = re.compile(r"\bCVE-\d{4}-\d{4,7}\b", re.IGNORECASE)
MAX_LOG_LIMIT = 50
MESSAGE_PREVIEW_CHARS = 300


def _enum(value: Any) -> Any:
    return getattr(value, "value", value)


def _iso(value: Any) -> Optional[str]:
    return value.isoformat() if value is not None and hasattr(value, "isoformat") else value


def _uuid(value: Any) -> Optional[uuid.UUID]:
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        return None


class SOCInvestigationToolkit:
    """Read-only evidence lookups over ``security_logs``, ``assets``, ``risks``, ``cves`` and the twin."""

    def __init__(self, db: AsyncSession, twin: Any = None):
        self.db = db
        self.twin = twin
        self.call_log: List[Dict[str, Any]] = []
        self._lock = asyncio.Lock()

    # ── bookkeeping ─────────────────────────────────────────────────────────

    def _record(self, tool: str, tool_input: Dict[str, Any], record_count: int, summary: str, ok: bool = True) -> str:
        ref = f"tool:{len(self.call_log) + 1}"
        self.call_log.append({
            "ref": ref,
            "tool": tool,
            "input": {k: (str(v) if v is not None else None) for k, v in tool_input.items()},
            "record_count": record_count,
            "summary": summary,
            "ok": ok,
        })
        return ref

    def _failed(self, tool: str, tool_input: Dict[str, Any], error: Exception, empty: Dict[str, Any]) -> Dict[str, Any]:
        logger.warning("Agent tool call failed", tool=tool, error=str(error))
        ref = self._record(tool, tool_input, 0, f"error: {str(error)[:160]}", ok=False)
        return {"ref": ref, **empty}

    # ── scope ───────────────────────────────────────────────────────────────

    async def resolve_incident_scope(self, incident: Dict[str, Any]) -> Dict[str, Any]:
        """
        Asset ids, CVE ids and source IPs the incident points at: its
        ``affected_assets``, its source risk (asset + CVE), IOC ips/cves, and
        CVE ids mentioned in the title/description.
        """
        tool_input = {"incident_id": incident.get("id"), "risk_id": incident.get("risk_id")}
        asset_ids: List[str] = [str(a) for a in incident.get("affected_assets") or [] if _uuid(a)]
        iocs = incident.get("iocs") or {}
        source_ips = [str(ip) for ip in (iocs.get("ips") or []) if ip][:10]
        text = f"{incident.get('title') or ''} {incident.get('description') or ''}"
        cve_ids = {c.upper() for c in CVE_RE.findall(text)}
        cve_ids |= {str(c).upper() for c in iocs.get("cves") or [] if CVE_RE.fullmatch(str(c))}

        try:
            risk_uuid = _uuid(incident.get("risk_id"))
            if risk_uuid:
                async with self._lock:
                    row = (await self.db.execute(
                        select(Risk.asset_id, CVE.cve_id)
                        .select_from(Risk)
                        .join(CVE, CVE.id == Risk.cve_id, isouter=True)
                        .where(Risk.id == risk_uuid)
                    )).first()
                if row:
                    if row.asset_id and str(row.asset_id) not in asset_ids:
                        asset_ids.insert(0, str(row.asset_id))
                    if row.cve_id:
                        cve_ids.add(row.cve_id.upper())
        except Exception as e:
            return self._failed("resolve_incident_scope", tool_input, e,
                                {"asset_ids": asset_ids, "cve_ids": sorted(cve_ids), "source_ips": source_ips})

        scope = {"asset_ids": asset_ids[:10], "cve_ids": sorted(cve_ids)[:10], "source_ips": source_ips}
        ref = self._record(
            "resolve_incident_scope", tool_input,
            len(scope["asset_ids"]) + len(scope["cve_ids"]) + len(scope["source_ips"]),
            f"{len(scope['asset_ids'])} asset(s), {len(scope['cve_ids'])} CVE(s), {len(scope['source_ips'])} source IP(s)",
        )
        return {"ref": ref, **scope}

    # ── tools ───────────────────────────────────────────────────────────────

    async def lookup_related_logs(
        self,
        asset_id: Optional[str] = None,
        source_ip: Optional[str] = None,
        limit: int = 10,
    ) -> Dict[str, Any]:
        """Most recent ``security_logs`` for an asset and/or source IP (at least one filter required)."""
        tool_input = {"asset_id": asset_id, "source_ip": source_ip, "limit": limit}
        limit = max(1, min(int(limit or 10), MAX_LOG_LIMIT))
        filters = []
        asset_uuid = _uuid(asset_id)
        if asset_uuid:
            filters.append(SecurityLog.asset_id == asset_uuid)
        if source_ip:
            filters.append(or_(SecurityLog.source_ip == str(source_ip), SecurityLog.destination_ip == str(source_ip)))
        if not filters:
            ref = self._record("lookup_related_logs", tool_input, 0, "no asset_id/source_ip filter; nothing queried")
            return {"ref": ref, "logs": []}

        try:
            async with self._lock:
                rows = (await self.db.execute(
                    select(SecurityLog).where(or_(*filters)).order_by(SecurityLog.created_at.desc()).limit(limit)
                )).scalars().all()
        except Exception as e:
            return self._failed("lookup_related_logs", tool_input, e, {"logs": []})

        logs = [
            {
                "id": str(r.id),
                "timestamp": _iso(r.created_at),
                "category": _enum(r.category),
                "severity": _enum(r.severity),
                "source": r.source,
                "source_ip": r.source_ip,
                "destination_ip": r.destination_ip,
                "destination_port": r.destination_port,
                "username": r.username,
                "asset_id": str(r.asset_id) if r.asset_id else None,
                # Attacker-influenced text: agents must wrap it before it reaches a prompt.
                "message": (r.message or "")[:MESSAGE_PREVIEW_CHARS],
            }
            for r in rows
        ]
        categories = sorted({l["category"] for l in logs if l["category"]})
        ref = self._record(
            "lookup_related_logs", tool_input, len(logs),
            f"{len(logs)} log(s)" + (f"; categories: {', '.join(categories)}" if categories else ""),
        )
        return {"ref": ref, "logs": logs}

    async def lookup_asset_and_risks(self, asset_id: str) -> Dict[str, Any]:
        """An asset's inventory record and its risks (highest BWVS first)."""
        tool_input = {"asset_id": asset_id}
        asset_uuid = _uuid(asset_id)
        if not asset_uuid:
            ref = self._record("lookup_asset_and_risks", tool_input, 0, "invalid asset id")
            return {"ref": ref, "asset": None, "risks": [], "max_bwvs": None}
        try:
            async with self._lock:
                asset = await self.db.get(Asset, asset_uuid)
                rows = (await self.db.execute(
                    select(Risk, CVE.cve_id)
                    .join(CVE, CVE.id == Risk.cve_id, isouter=True)
                    .where(Risk.asset_id == asset_uuid)
                    .order_by(Risk.bwvs_score.desc())
                    .limit(10)
                )).all()
        except Exception as e:
            return self._failed("lookup_asset_and_risks", tool_input, e, {"asset": None, "risks": [], "max_bwvs": None})

        asset_data = None
        if asset:
            asset_data = {
                "id": str(asset.id),
                "name": asset.name,
                "hostname": asset.hostname,
                "ip_address": asset.ip_address,
                "asset_type": _enum(asset.asset_type),
                "criticality": _enum(asset.criticality),
                "exposure_level": _enum(asset.exposure_level),
                "business_unit": asset.business_unit,
                "daily_revenue_impact": asset.daily_revenue_impact,
                "is_active": asset.is_active,
            }
        risks = [
            {
                "id": str(risk.id),
                "title": (risk.title or "")[:200],
                "cve_id": cve_id,
                "bwvs_score": round(float(risk.bwvs_score or 0.0), 2),
                "priority_score": round(float(risk.priority_score or 0.0), 2),
                "status": _enum(risk.status),
            }
            for risk, cve_id in rows
        ]
        max_bwvs = max((r["bwvs_score"] for r in risks), default=None)
        ref = self._record(
            "lookup_asset_and_risks", tool_input, (1 if asset_data else 0) + len(risks),
            (f"asset {asset_data['name']} ({asset_data['criticality']}, {asset_data['exposure_level']})" if asset_data else "asset not found")
            + f"; {len(risks)} risk(s)" + (f", max BWVS {max_bwvs}" if max_bwvs is not None else ""),
        )
        return {"ref": ref, "asset": asset_data, "risks": risks, "max_bwvs": max_bwvs}

    async def lookup_cve_intel(self, cve_id: str) -> Dict[str, Any]:
        """CVSS, KEV status, exploit availability and description for a CVE id."""
        tool_input = {"cve_id": cve_id}
        key = str(cve_id or "").strip().upper()
        if not CVE_RE.fullmatch(key):
            ref = self._record("lookup_cve_intel", tool_input, 0, "invalid CVE id")
            return {"ref": ref, "cve": None}
        try:
            async with self._lock:
                cve = (await self.db.execute(select(CVE).where(CVE.cve_id == key))).scalar_one_or_none()
        except Exception as e:
            return self._failed("lookup_cve_intel", tool_input, e, {"cve": None})

        if not cve:
            ref = self._record("lookup_cve_intel", tool_input, 0, f"{key} not in catalog")
            return {"ref": ref, "cve": None}
        data = {
            "cve_id": cve.cve_id,
            "cvss_score": cve.cvss_score,
            "severity": (cve.severity or "").lower() or None,
            "cisa_kev": bool(cve.cisa_kev),
            "has_exploit": bool(cve.has_exploit),
            "exploit_sources": list(cve.exploit_sources or [])[:5],
            "attack_vector": cve.attack_vector,
            "affected_software": list(cve.affected_software or [])[:10],
            "published_date": _iso(cve.published_date),
            # Third-party text: wrap before prompting.
            "description": (cve.description or "")[:600],
        }
        flags = [f for f, on in (("CISA KEV", data["cisa_kev"]), ("public exploit", data["has_exploit"])) if on]
        ref = self._record(
            "lookup_cve_intel", tool_input, 1,
            f"{data['cve_id']} CVSS {data['cvss_score']}" + (f"; {', '.join(flags)}" if flags else ""),
        )
        return {"ref": ref, "cve": data}

    async def compute_blast_radius(self, asset_id: str, max_hops: int = 3) -> Dict[str, Any]:
        """Downstream reachable twin nodes and attack paths to critical nodes from an asset."""
        tool_input = {"asset_id": asset_id, "max_hops": max_hops}
        empty = {"node_id": None, "blast_radius": None, "critical_paths": []}
        if self.twin is None:
            ref = self._record("compute_blast_radius", tool_input, 0, "digital twin unavailable")
            return {"ref": ref, **empty}
        try:
            if self.twin.graph.number_of_nodes() == 0:
                from app.services.topology_service import TopologyService
                async with self._lock:
                    await TopologyService(self.db).hydrate(self.twin, generate_default_edges=False)

            node_id = self._resolve_twin_node(str(asset_id))
            if node_id is None:
                ref = self._record("compute_blast_radius", tool_input, 0, "asset not present in digital twin")
                return {"ref": ref, **empty}

            radius = self.twin.calculate_blast_radius(node_id, max_hops=max(1, min(int(max_hops), 6)))
            critical_targets = [
                aid for aid, meta in self.twin.asset_metadata.items()
                if meta.get("criticality") == "critical" and aid != node_id
            ][:8]
            paths = []
            for target in critical_targets:
                for path in self.twin.find_attack_paths_bfs(node_id, target, max_depth=6)[:1]:
                    paths.append({"target": target, "path": path, "hops": len(path) - 1})
            paths.sort(key=lambda p: p["hops"])
        except Exception as e:
            return self._failed("compute_blast_radius", tool_input, e, empty)

        affected = radius.get("total_affected_assets", 0) if isinstance(radius, dict) else 0
        ref = self._record(
            "compute_blast_radius", tool_input, affected,
            f"{affected} reachable node(s) within {max_hops} hops; {len(paths)} path(s) to critical nodes",
        )
        return {"ref": ref, "node_id": node_id, "blast_radius": radius, "critical_paths": paths[:5]}

    def _resolve_twin_node(self, asset_id: str) -> Optional[str]:
        if asset_id in self.twin.graph:
            return asset_id
        for node, meta in self.twin.asset_metadata.items():
            if str((meta.get("metadata") or {}).get("asset_id")) == asset_id:
                return node
        return None

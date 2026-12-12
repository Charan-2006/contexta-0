"""
Contexta Backend - Security Analyst Agent (DAG stage 1)

Initial triage: correlates the incident with ``security_logs`` and the affected
assets' risk register, extracts indicators, and sets the evidence-based
severity that later stages may not go below.
"""

from collections import Counter
from typing import Dict, Any, List
import structlog

from app.agents.base import BaseAgent, Evidence
from app.agents.security import max_severity

logger = structlog.get_logger()

LOG_SEVERITY_MAP = {"critical": "critical", "high": "high", "medium": "medium", "low": "low", "info": "low"}


def severity_from_bwvs(bwvs: Any) -> str:
    try:
        score = float(bwvs)
    except (TypeError, ValueError):
        return None
    if score >= 80:
        return "critical"
    if score >= 60:
        return "high"
    if score >= 40:
        return "medium"
    return "low"


class AnalystAgent(BaseAgent):
    """
    Security Analyst Agent.

    Tools: ``lookup_related_logs`` (per asset and per IOC source IP) and
    ``lookup_asset_and_risks``. Writes ``iocs``, ``timeline``, ``assets``,
    ``primary_asset_id``, ``cve_ids`` and ``evidence_severity`` to shared state.
    """

    def __init__(self):
        super().__init__(name="Senior Security Analyst", agent_type="analyst")

    async def _gather_evidence(self, incident_data, state, toolkit, evidence: Evidence) -> None:
        scope = state.get("scope") or {}
        logs: Dict[str, Dict[str, Any]] = {}
        assets: List[Dict[str, Any]] = []

        for asset_id in (scope.get("asset_ids") or [])[:3]:
            result = await toolkit.lookup_related_logs(asset_id=asset_id, limit=15)
            evidence.cite(result["ref"])
            logs.update({log["id"]: log for log in result["logs"]})

            info = await toolkit.lookup_asset_and_risks(asset_id)
            evidence.cite(info["ref"])
            if info.get("asset"):
                assets.append({**info["asset"], "risks": info["risks"], "max_bwvs": info["max_bwvs"]})

        for ip in (scope.get("source_ips") or [])[:2]:
            result = await toolkit.lookup_related_logs(source_ip=ip, limit=10)
            evidence.cite(result["ref"])
            logs.update({log["id"]: log for log in result["logs"]})

        ordered = sorted(logs.values(), key=lambda l: l.get("timestamp") or "")
        categories = Counter(l["category"] for l in ordered if l.get("category"))
        source_ips = Counter(l["source_ip"] for l in ordered if l.get("source_ip"))
        evidence.facts = {
            "log_count": len(ordered),
            "log_categories": dict(categories),
            "max_log_severity": max_severity(*(LOG_SEVERITY_MAP.get(l.get("severity")) for l in ordered)),
            "top_source_ips": [ip for ip, _ in source_ips.most_common(5)],
            "first_seen": ordered[0]["timestamp"] if ordered else None,
            "last_seen": ordered[-1]["timestamp"] if ordered else None,
            "assets": [
                {k: a.get(k) for k in ("id", "name", "criticality", "exposure_level", "max_bwvs")}
                for a in assets
            ],
            "top_risks": [r for a in assets for r in a["risks"][:3]],
            "_logs": ordered,  # internal; stripped from the prompt below
        }
        if ordered:
            evidence.untrusted["siem_log_messages"] = "\n".join(
                f"[{l.get('timestamp')}] {l.get('category')} {l.get('source_ip')} -> "
                f"{l.get('destination_ip')}:{l.get('destination_port')} user={l.get('username')}: {l.get('message')}"
                for l in ordered[:20]
            )

    def _trusted_context(self, state, evidence):
        context = super()._trusted_context(state, evidence)
        context["evidence_facts"] = {k: v for k, v in evidence.facts.items() if not k.startswith("_")}
        return context

    def _ground(self, analysis, incident_data, state, evidence):
        facts = evidence.facts
        if not facts:
            return analysis
        findings: List[str] = []
        if facts.get("log_count"):
            cats = ", ".join(f"{c} x{n}" for c, n in sorted(facts["log_categories"].items(), key=lambda x: -x[1]))
            findings.append(f"{facts['log_count']} correlated security log(s) ({cats}) between "
                            f"{facts['first_seen']} and {facts['last_seen']}")
        if facts.get("top_source_ips"):
            findings.append(f"Top source IPs in telemetry: {', '.join(facts['top_source_ips'][:3])}")
        for asset in facts.get("assets") or []:
            findings.append(
                f"Affected asset {asset['name']}: {asset['criticality']} criticality, {asset['exposure_level']} exposure"
                + (f", max BWVS {asset['max_bwvs']}" if asset.get("max_bwvs") is not None else "")
            )
        top_risk = max(facts.get("top_risks") or [], key=lambda r: r["bwvs_score"], default=None)
        if top_risk:
            findings.append(f"Highest-risk exposure: {top_risk['cve_id'] or top_risk['title']} (BWVS {top_risk['bwvs_score']})")

        analysis["key_findings"] = findings + list(analysis.get("key_findings") or [])
        analysis["evidence_summary"] = {k: v for k, v in facts.items() if not k.startswith("_")}

        iocs = dict(analysis.get("indicators_of_compromise") or {})
        iocs["ips"] = sorted(set(iocs.get("ips") or []) | set(facts.get("top_source_ips") or []))
        users = sorted({l["username"] for l in facts.get("_logs") or [] if l.get("username")})
        if users:
            iocs["usernames"] = users
        analysis["indicators_of_compromise"] = iocs

        asset_names = [a["name"] for a in facts.get("assets") or []]
        if asset_names:
            analysis["affected_systems"] = asset_names + [
                s for s in analysis.get("affected_systems") or [] if s not in asset_names
            ]

        analysis["severity"] = max_severity(
            analysis.get("severity"),
            facts.get("max_log_severity"),
            severity_from_bwvs(top_risk["bwvs_score"]) if top_risk else None,
        )
        return analysis

    def _enrich(self, analysis, incident_data, state):
        """Merge incident IOCs and flag advanced attack stages."""
        incident_iocs = incident_data.get("iocs") or {}
        ai_iocs = analysis.get("indicators_of_compromise") or {}
        merged = dict(ai_iocs)
        for key in ("ips", "domains", "hashes", "other"):
            merged[key] = sorted({str(x) for x in (incident_iocs.get(key) or []) + (ai_iocs.get(key) or [])})
        analysis["indicators_of_compromise"] = merged

        attack_stage = str(analysis.get("attack_stage", "")).lower()
        if attack_stage in ["actions", "actions_on_objectives", "command_control", "installation"]:
            analysis["severity_upgrade_recommended"] = True
            analysis.setdefault("recommendations", []).insert(
                0, "URGENT: Attack appears to be in advanced stage. Immediate containment required."
            )
        return analysis

    def _state_updates(self, analysis, incident_data, state, evidence):
        facts = evidence.facts
        logs = facts.get("_logs") or []
        assets = facts.get("assets") or []
        iocs = analysis.get("indicators_of_compromise") or {}
        return {
            "iocs": {k: iocs.get(k) or [] for k in ("ips", "domains", "hashes", "usernames")},
            "timeline": [
                {k: l.get(k) for k in ("id", "timestamp", "category", "severity", "source_ip",
                                       "destination_ip", "destination_port", "username", "asset_id")}
                for l in logs
            ],
            "assets": assets,
            "primary_asset_id": assets[0]["id"] if assets else ((state.get("scope") or {}).get("asset_ids") or [None])[0],
            "cve_ids": sorted({r["cve_id"] for r in facts.get("top_risks") or [] if r.get("cve_id")}),
            "evidence_severity": analysis.get("severity"),
        }

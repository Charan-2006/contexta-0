"""
Contexta Backend - Digital Forensics Agent (DAG stage 2, parallel with intel)

Reconstructs the attack sequence: pivots on the source IPs Stage 1 extracted
(``lookup_related_logs``) and merges them with the Stage 1 timeline into an
ordered event sequence with entry point, dwell time and kill-chain progression.
"""

from datetime import datetime
from typing import Dict, Any, List, Optional
import structlog

from app.agents.base import BaseAgent, Evidence
from app.agents.security import max_severity

logger = structlog.get_logger()

# Rough kill-chain order of SIEM categories.
CATEGORY_STAGE = {
    "port_scan": 1, "anomaly": 2, "login_failure": 2, "brute_force": 3,
    "malware_alert": 4, "privilege_escalation": 5, "data_exfiltration": 6,
}
SEQUENCE_FIELDS = ("id", "timestamp", "category", "severity", "source_ip", "destination_ip",
                   "destination_port", "username", "asset_id")


def _parse_ts(value: Optional[str]) -> Optional[datetime]:
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")) if value else None
    except ValueError:
        return None


class ForensicsAgent(BaseAgent):
    """
    Digital Forensics Agent.

    Tools: ``lookup_related_logs`` (per Stage 1 source IP). Reads: analyst.
    Writes ``attack_sequence`` and an extended ``timeline`` to shared state.
    """

    reads_upstream = ("analyst",)

    def __init__(self):
        super().__init__(name="Digital Forensics Investigator", agent_type="forensics")

    async def _gather_evidence(self, incident_data, state, toolkit, evidence: Evidence) -> None:
        events: Dict[str, Dict[str, Any]] = {e["id"]: e for e in state.get("timeline") or [] if e.get("id")}
        messages: List[str] = []
        for ip in ((state.get("iocs") or {}).get("ips") or [])[:3]:
            result = await toolkit.lookup_related_logs(source_ip=ip, limit=20)
            evidence.cite(result["ref"])
            for log in result["logs"]:
                if log["id"] not in events:
                    events[log["id"]] = {k: log.get(k) for k in SEQUENCE_FIELDS}
                    messages.append(f"[{log.get('timestamp')}] {log.get('category')}: {log.get('message')}")

        sequence = sorted(events.values(), key=lambda e: e.get("timestamp") or "")
        evidence.facts = {"attack_sequence": sequence[:30], "event_count": len(sequence)}
        if messages:
            evidence.untrusted["pivot_log_messages"] = "\n".join(messages[:20])

    def _ground(self, analysis, incident_data, state, evidence):
        sequence = evidence.facts.get("attack_sequence") or []
        if not sequence:
            return analysis
        first, last = sequence[0], sequence[-1]
        categories = list(dict.fromkeys(e["category"] for e in sequence if e.get("category")))
        progression = sorted(categories, key=lambda c: CATEGORY_STAGE.get(c, 0))

        start, end = _parse_ts(first.get("timestamp")), _parse_ts(last.get("timestamp"))
        dwell = None
        if start and end:
            minutes = int((end - start).total_seconds() // 60)
            dwell = f"{minutes // 60}h {minutes % 60}m" if minutes >= 60 else f"{minutes} minutes"

        destinations = sorted({e["destination_ip"] for e in sequence if e.get("destination_ip")})
        entry = (f"{first.get('source_ip') or 'unknown source'} -> {first.get('destination_ip') or 'asset'}"
                 f"{':' + str(first['destination_port']) if first.get('destination_port') else ''} ({first.get('category')})")

        findings = [
            f"Attack sequence of {len(sequence)} event(s): {' -> '.join(progression)}",
            f"Earliest evidence: {first.get('timestamp')} via {entry}",
        ]
        if dwell:
            findings.append(f"Observed dwell time: {dwell}")
        if len(destinations) > 1:
            findings.append(f"Lateral movement across {len(destinations)} destination hosts: {', '.join(destinations[:5])}")

        analysis["key_findings"] = findings + list(analysis.get("key_findings") or [])
        analysis["attack_sequence"] = sequence
        analysis["entry_point"] = entry
        if dwell:
            analysis["dwell_time_estimate"] = dwell
        analysis["attack_reconstruction"] = " -> ".join(
            f"{e.get('timestamp')} {e.get('category')}" for e in sequence[:8]
        )
        ev = dict(analysis.get("evidence_analysis") or {})
        ev["lateral_movement"] = destinations if len(destinations) > 1 else ev.get("lateral_movement", [])
        exfil = [e for e in sequence if e.get("category") == "data_exfiltration"]
        if exfil:
            ev["data_exfiltration"] = [f"{e.get('timestamp')} {e.get('source_ip')} -> {e.get('destination_ip')}" for e in exfil]
        analysis["evidence_analysis"] = ev

        top_stage = max((CATEGORY_STAGE.get(c, 0) for c in categories), default=0)
        stage_severity = "critical" if top_stage >= 5 else "high" if top_stage >= 3 else None
        analysis["severity"] = max_severity(analysis.get("severity"), stage_severity)
        return analysis

    def _enrich(self, analysis, incident_data, state):
        return self._add_forensic_guidance(analysis, incident_data)

    def _state_updates(self, analysis, incident_data, state, evidence):
        sequence = evidence.facts.get("attack_sequence") or []
        return {
            "attack_sequence": sequence,
            "timeline": sequence,
            "entry_point": analysis.get("entry_point"),
        }

    def _add_forensic_guidance(
        self,
        analysis: Dict[str, Any],
        incident_data: Dict[str, Any]
    ) -> Dict[str, Any]:
        """
        Add forensic best practices and guidance.
        
        Args:
            analysis: Raw AI analysis
            incident_data: Original incident data
            
        Returns:
            Enriched analysis
        """
        # Add standard evidence collection checklist
        affected_assets = incident_data.get("affected_assets", [])
        
        evidence_checklist = [
            "Memory dump from affected systems",
            "Disk images (forensic copy)",
            "Network packet captures",
            "System and security logs",
            "Application logs",
            "Email headers and attachments",
            "Malware samples (isolated)",
            "Registry exports (Windows)",
            "Browser history and cache",
            "Cloud service logs"
        ]
        
        analysis["evidence_collection_checklist"] = evidence_checklist
        
        # Add chain of custody reminder
        analysis["chain_of_custody"] = {
            "reminder": "Maintain strict chain of custody for all evidence",
            "steps": [
                "Document who collected the evidence",
                "Record date, time, and location",
                "Use write blockers for disk imaging",
                "Calculate and record hash values",
                "Store evidence in secure location",
                "Log all access to evidence"
            ]
        }
        
        # Add timeline reconstruction guidance
        analysis["timeline_guidance"] = {
            "key_timestamps": [
                "Initial compromise/entry point",
                "Privilege escalation events",
                "Lateral movement activities",
                "Data access/exfiltration",
                "Persistence mechanism installation",
                "Detection/discovery"
            ],
            "sync_note": "Ensure all timestamps are normalized to UTC"
        }
        
        return analysis

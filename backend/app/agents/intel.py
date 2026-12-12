"""
Contexta Backend - Threat Intelligence Agent (DAG stage 2, parallel with forensics)

Threat intel and attribution: looks up every CVE in scope (the incident's own
and those Stage 1 found on the affected assets) and correlates with the
indicators the analyst extracted.
"""

from typing import Dict, Any, List
import structlog

from app.agents.base import BaseAgent, Evidence
from app.agents.security import max_severity

logger = structlog.get_logger()


class IntelAgent(BaseAgent):
    """
    Threat Intelligence Agent.

    Tools: ``lookup_cve_intel``. Reads: analyst. Writes ``threat_intel``
    (per-CVE CVSS/KEV/exploit facts) to shared state.
    """

    reads_upstream = ("analyst",)

    def __init__(self):
        super().__init__(name="Threat Intelligence Analyst", agent_type="intel")

    async def _gather_evidence(self, incident_data, state, toolkit, evidence: Evidence) -> None:
        scope = state.get("scope") or {}
        cve_ids = list(dict.fromkeys((scope.get("cve_ids") or []) + (state.get("cve_ids") or [])))[:4]
        cves: List[Dict[str, Any]] = []
        for cve_id in cve_ids:
            result = await toolkit.lookup_cve_intel(cve_id)
            evidence.cite(result["ref"])
            if result.get("cve"):
                cves.append(result["cve"])

        evidence.facts = {
            "cves": [{k: v for k, v in c.items() if k != "description"} for c in cves],
            "stage1_indicator_counts": {k: len(v or []) for k, v in (state.get("iocs") or {}).items()},
        }
        if cves:
            evidence.untrusted["cve_descriptions"] = "\n".join(f"{c['cve_id']}: {c['description']}" for c in cves)
        if state.get("iocs"):
            evidence.untrusted["stage1_indicators"] = str(state["iocs"])

    def _ground(self, analysis, incident_data, state, evidence):
        cves = evidence.facts.get("cves") or []
        if not cves:
            return analysis
        findings = []
        for c in cves:
            flags = [f for f, on in (("CISA KEV (actively exploited)", c["cisa_kev"]), ("public exploit", c["has_exploit"])) if on]
            findings.append(f"{c['cve_id']}: CVSS {c['cvss_score']}" + (f" · {' · '.join(flags)}" if flags else ""))
        analysis["key_findings"] = findings + list(analysis.get("key_findings") or [])
        analysis["related_threats"] = [c["cve_id"] for c in cves] + [
            t for t in analysis.get("related_threats") or [] if t not in {c["cve_id"] for c in cves}
        ]
        analysis["cve_intel"] = cves

        kev = any(c["cisa_kev"] for c in cves)
        exploit = any(c["has_exploit"] for c in cves)
        max_cvss = max((c["cvss_score"] or 0.0 for c in cves), default=0.0)
        analysis["exploitation_status"] = (
            "actively exploited (CISA KEV)" if kev else "public exploit available" if exploit else "no known exploitation"
        )
        cve_severity = "critical" if (kev and max_cvss >= 9.0) else "high" if (kev or max_cvss >= 7.0) else None
        analysis["severity"] = max_severity(analysis.get("severity"), cve_severity)
        if kev:
            analysis.setdefault("recommendations", []).insert(
                0, f"Prioritise patching {', '.join(c['cve_id'] for c in cves if c['cisa_kev'])} (CISA KEV)"
            )
        return analysis

    def _enrich(self, analysis, incident_data, state):
        return self._enrich_with_intel(analysis, incident_data)

    def _state_updates(self, analysis, incident_data, state, evidence):
        cves = evidence.facts.get("cves") or []
        return {
            "threat_intel": {
                "cves": cves,
                "kev": any(c["cisa_kev"] for c in cves),
                "max_cvss": max((c["cvss_score"] or 0.0 for c in cves), default=None),
                "threat_level": analysis.get("threat_level"),
                "exploitation_status": analysis.get("exploitation_status"),
            },
            "iocs": {"cves": [c["cve_id"] for c in cves]},
        }

    def _enrich_with_intel(
        self,
        analysis: Dict[str, Any],
        incident_data: Dict[str, Any]
    ) -> Dict[str, Any]:
        """
        Enrich analysis with threat intelligence context.
        
        Args:
            analysis: Raw AI analysis
            incident_data: Original incident data
            
        Returns:
            Enriched analysis
        """
        # Map TTPs to MITRE ATT&CK IDs if not present
        ttps = analysis.get("ttps") if isinstance(analysis.get("ttps"), dict) else {}
        techniques = ttps.get("techniques", [])
        
        # Add MITRE technique IDs based on common patterns
        mitre_mapping = self._map_to_mitre(techniques)
        analysis["mitre_attack_mapping"] = mitre_mapping
        
        # Add threat level assessment
        threat_actor = analysis.get("threat_actor") if isinstance(analysis.get("threat_actor"), dict) else {}
        actor_type = threat_actor.get("type", "unknown")
        
        threat_level = "MEDIUM"
        if actor_type == "APT":
            threat_level = "CRITICAL"
        elif actor_type == "cybercrime":
            threat_level = "HIGH"
        if str(analysis.get("exploitation_status", "")).startswith("actively exploited"):
            threat_level = "CRITICAL"

        analysis["threat_level"] = threat_level
        
        return analysis
    
    def _map_to_mitre(self, techniques: list) -> Dict[str, list]:
        """
        Map technique descriptions to MITRE ATT&CK IDs.
        
        Args:
            techniques: List of technique descriptions
            
        Returns:
            MITRE mapping
        """
        # Common technique to MITRE mapping
        mitre_mapping = {
            "phishing": ["T1566"],
            "spearphishing": ["T1566.001", "T1566.002"],
            "credential dumping": ["T1003"],
            "mimikatz": ["T1003.001"],
            "pass the hash": ["T1550.002"],
            "lateral movement": ["T1021"],
            "rdp": ["T1021.001"],
            "smb": ["T1021.002"],
            "command and control": ["T1071"],
            "data exfiltration": ["T1041"],
            "ransomware": ["T1486"],
            "encryption": ["T1486"],
            "persistence": ["T1547"],
            "registry": ["T1547.001"],
            "scheduled task": ["T1053.005"],
            "powershell": ["T1059.001"],
            "cmd": ["T1059.003"],
        }
        
        mapped = []
        for tech in techniques or []:
            tech_lower = str(tech).lower()
            for keyword, ids in mitre_mapping.items():
                if keyword in tech_lower:
                    mapped.extend(ids)
        
        return {
            "technique_ids": list(set(mapped)),
            "techniques": techniques
        }

"""
Contexta Backend - Response Coordination Agent (DAG stage 3b, final)

Reads all four upstream agents from ``shared_state`` and turns their evidence
into prioritised, targeted containment actions. Destructive steps (isolate,
block, disable, reset, reimage) are always ``requires_approval: True`` — set by
``sanitize_agent_output``, which model output cannot override.
"""

from typing import Dict, Any, List
import structlog

from app.agents.base import BaseAgent, Evidence
from app.agents.security import max_severity, SEVERITY_RANK

logger = structlog.get_logger()

UPSTREAM = ("analyst", "intel", "forensics", "business")
ACCOUNT_ABUSE_CATEGORIES = {"brute_force", "login_failure", "privilege_escalation"}


class ResponseAgent(BaseAgent):
    """
    Response Coordination Agent.

    Tools: none (consumes the four upstream outputs). Every generated action
    cites the upstream agent whose evidence justified it.
    """

    reads_upstream = UPSTREAM

    def __init__(self):
        super().__init__(name="Response Coordinator", agent_type="response")

    async def _gather_evidence(self, incident_data, state, toolkit, evidence: Evidence) -> None:
        self._collect_upstream_facts(state, evidence)

    def _collect_upstream_facts(self, state, evidence: Evidence) -> None:
        upstream = state.get("upstream") or {}
        primary = state.get("primary_asset_id")
        asset = next((a for a in state.get("assets") or [] if a.get("id") == primary), None)
        sequence = state.get("attack_sequence") or state.get("timeline") or []
        intel = state.get("threat_intel") or {}
        radius = state.get("blast_radius") or {}
        evidence.facts = {
            "upstream_received": [a for a in UPSTREAM if a in upstream],
            "upstream_severities": {a: upstream[a].get("severity") for a in UPSTREAM if a in upstream},
            "primary_asset": {"id": asset["id"], "name": asset["name"]} if asset else ({"id": primary} if primary else None),
            "attacker_ips": list(((state.get("iocs") or {}).get("ips") or []))[:5],
            "abused_accounts": sorted({
                e["username"] for e in sequence
                if e.get("username") and e.get("category") in ACCOUNT_ABUSE_CATEGORIES
            })[:5],
            "exploited_cves": [c["cve_id"] for c in intel.get("cves") or [] if c.get("cisa_kev") or c.get("has_exploit")],
            "critical_assets_at_risk": list(radius.get("critical_assets_at_risk") or [])[:5],
            "exfiltration_observed": any(e.get("category") == "data_exfiltration" for e in sequence),
        }

    def _ground(self, analysis, incident_data, state, evidence):
        if not evidence.facts:
            self._collect_upstream_facts(state, evidence)
        facts = evidence.facts
        upstream = state.get("upstream") or {}
        severity = max_severity(
            incident_data.get("severity"), state.get("evidence_severity"),
            *facts.get("upstream_severities", {}).values(),
        ) or "medium"
        high = SEVERITY_RANK[severity] >= SEVERITY_RANK["high"]

        actions: List[Dict[str, Any]] = []
        asset = facts.get("primary_asset")
        asset_label = (asset or {}).get("name") or (asset or {}).get("id")
        if asset_label:
            actions.append({
                "action": f"Preserve volatile evidence (memory, logs) on {asset_label} before any change",
                "action_type": "preserve_evidence", "target": asset_label, "owner": "Forensics",
                "evidence_refs": ["agent:forensics", "agent:analyst"],
            })
            if high or facts.get("exfiltration_observed"):
                actions.append({
                    "action": f"Isolate host {asset_label} from the network",
                    "action_type": "isolate_host", "target": asset_label, "owner": "SOC Tier 2",
                    "evidence_refs": ["agent:analyst", "agent:business"],
                })
        for ip in facts.get("attacker_ips") or []:
            actions.append({
                "action": f"Block source IP {ip} at the perimeter firewall",
                "action_type": "block_ip", "target": ip, "owner": "Network Engineering",
                "evidence_refs": ["agent:analyst", "agent:forensics"],
            })
        for user in facts.get("abused_accounts") or []:
            actions.append({
                "action": f"Disable account {user} and revoke its sessions",
                "action_type": "disable_user", "target": user, "owner": "Identity Team",
                "evidence_refs": ["agent:forensics"],
            })
        for cve in facts.get("exploited_cves") or []:
            actions.append({
                "action": f"Apply patch or virtual patch for {cve}",
                "action_type": "patch_vulnerability", "target": cve, "owner": "Vulnerability Management",
                "evidence_refs": ["agent:intel"],
            })
        for node in facts.get("critical_assets_at_risk") or []:
            actions.append({
                "action": f"Raise monitoring on critical downstream asset {node}",
                "action_type": "monitor", "target": str(node), "owner": "SOC Tier 1",
                "evidence_refs": ["agent:business"],
            })

        model_actions = analysis.get("immediate_actions") if isinstance(analysis.get("immediate_actions"), list) else []
        analysis["immediate_actions"] = actions + model_actions
        analysis["upstream_inputs"] = {
            name: {"summary": upstream[name].get("summary"), "severity": upstream[name].get("severity")}
            for name in UPSTREAM if name in upstream
        }
        analysis["severity"] = max_severity(analysis.get("severity"), severity)
        analysis["response_priority"] = max_severity(analysis.get("response_priority"), severity)
        if actions:
            analysis["recommendations"] = [a["action"] for a in actions[:5]] + [
                r for r in analysis.get("recommendations") or [] if r not in {a["action"] for a in actions}
            ]
        if facts.get("upstream_received"):
            analysis["summary"] = (
                f"Response plan built from {len(facts['upstream_received'])} upstream agent(s) "
                f"({', '.join(facts['upstream_received'])}): {len(actions)} evidence-driven action(s), "
                f"priority {severity.upper()}."
            )
        return analysis

    def _enrich(self, analysis, incident_data, state):
        return self._create_response_plan(analysis, incident_data, state)

    def _state_updates(self, analysis, incident_data, state, evidence):
        actions = analysis.get("immediate_actions") or []
        return {"approval_required_actions": [a for a in actions if a.get("requires_approval")]}

    def _create_response_plan(
        self,
        analysis: Dict[str, Any],
        incident_data: Dict[str, Any],
        context: Dict[str, Any] = None
    ) -> Dict[str, Any]:
        """
        Create structured response plan.
        
        Args:
            analysis: Raw AI analysis
            incident_data: Original incident data
            context: Additional context
            
        Returns:
            Response plan
        """
        context = context or {}
        incident_type = incident_data.get("type", "unknown")
        severity = incident_data.get("severity", "medium")
        
        # Map incident types to playbook recommendations
        playbook_map = {
            "malware": ["malware-containment", "endpoint-isolation", "forensic-collection"],
            "ransomware": ["ransomware-response", "backup-verification", "ransom-decision-tree"],
            "data_breach": ["data-breach-response", "evidence-preservation", "notification-workflow"],
            "ddos": ["ddos-mitigation", "traffic-analysis", "capacity-scaling"],
            "phishing": ["phishing-response", "credential-reset", "awareness-campaign"],
            "insider_threat": ["insider-threat-response", "access-revocation", "legal-coordination"],
            "apt": ["apt-response", "threat-hunting", "network-segmentation"],
            "vulnerability_exploitation": ["patch-management", "vulnerability-remediation", "network-isolation"],
            "unauthorized_access": ["access-incident-response", "credential-reset", "mfa-enforcement"],
            "unknown": ["generic-incident-response", "triage-workflow"]
        }
        
        analysis["recommended_playbooks"] = playbook_map.get(
            incident_type, 
            playbook_map["unknown"]
        )
        
        # Create phase-based response plan
        analysis["response_phases"] = {
            "phase_1_detection": {
                "status": "completed",
                "duration": "0-15 minutes",
                "actions": [
                    "Alert received and acknowledged",
                    "Initial triage completed",
                    "Severity assessment done"
                ]
            },
            "phase_2_containment": {
                "status": "in_progress" if severity in ["critical", "high"] else "pending",
                "duration": "15-60 minutes",
                "actions": self._get_containment_actions(incident_type)
            },
            "phase_3_eradication": {
                "status": "pending",
                "duration": "1-24 hours",
                "actions": self._get_eradication_actions(incident_type)
            },
            "phase_4_recovery": {
                "status": "pending",
                "duration": "24-72 hours",
                "actions": [
                    "Restore from clean backups",
                    "Validate system integrity",
                    "Gradual service restoration",
                    "Monitor for recurrence"
                ]
            },
            "phase_5_lessons_learned": {
                "status": "pending",
                "duration": "1-2 weeks post-incident",
                "actions": [
                    "Conduct post-incident review",
                    "Document timeline and actions",
                    "Identify improvement areas",
                    "Update playbooks and procedures"
                ]
            }
        }
        
        # Add resource requirements
        analysis["resource_requirements"] = self._estimate_resources(severity)
        
        # Add communication plan
        analysis["communication_plan"] = {
            "internal": {
                "frequency": "Every 30 minutes" if severity == "critical" else "Every hour",
                "channels": ["Incident Slack channel", "Status page", "Email"],
                "stakeholders": ["SOC Team", "Management", "Affected teams"]
            },
            "external": {
                "required": severity in ["critical", "high"],
                "channels": ["Customer portal", "PR statement", "Regulatory filing"],
                "approval_required": True
            }
        }
        
        return analysis
    
    def _get_containment_actions(self, incident_type: str) -> List[str]:
        """Get containment actions based on incident type."""
        containment_map = {
            "malware": [
                "Isolate affected endpoints from network",
                "Block malicious IPs/domains at firewall",
                "Disable compromised accounts",
                "Preserve evidence before remediation"
            ],
            "ransomware": [
                "Immediately disconnect affected systems",
                "Block lateral movement paths",
                "Isolate backup systems",
                "Engage incident response team"
            ],
            "data_breach": [
                "Identify and isolate compromised systems",
                "Revoke compromised credentials",
                "Block data exfiltration channels",
                "Enable enhanced logging"
            ],
            "ddos": [
                "Enable DDoS protection services",
                "Rate limit suspicious traffic",
                "Scale infrastructure capacity",
                "Activate CDN caching"
            ],
            "phishing": [
                "Block phishing URLs/domains",
                "Quarantine phishing emails",
                "Reset compromised credentials",
                "Alert targeted users"
            ],
            "unauthorized_access": [
                "Disable compromised accounts",
                "Terminate active sessions",
                "Block source IPs",
                "Review access logs"
            ]
        }
        
        return containment_map.get(incident_type, [
            "Isolate affected systems",
            "Block suspicious activity",
            "Preserve evidence",
            "Assess scope of impact"
        ])
    
    def _get_eradication_actions(self, incident_type: str) -> List[str]:
        """Get eradication actions based on incident type."""
        eradication_map = {
            "malware": [
                "Run full antimalware scans",
                "Remove malicious files and registry entries",
                "Patch exploited vulnerabilities",
                "Rebuild severely compromised systems"
            ],
            "ransomware": [
                "Wipe and reimage affected systems",
                "Restore from clean backups",
                "Patch entry point vulnerabilities",
                "Strengthen endpoint protection"
            ],
            "data_breach": [
                "Remove attacker persistence mechanisms",
                "Rotate all potentially compromised credentials",
                "Patch exploited vulnerabilities",
                "Implement additional controls"
            ],
            "phishing": [
                "Remove phishing emails from all mailboxes",
                "Block attacker infrastructure",
                "Reset all potentially compromised passwords",
                "Enable MFA for affected accounts"
            ]
        }
        
        return eradication_map.get(incident_type, [
            "Remove malicious artifacts",
            "Patch vulnerabilities",
            "Reset compromised credentials",
            "Strengthen security controls"
        ])
    
    def _estimate_resources(self, severity: str) -> Dict[str, Any]:
        """Estimate resource requirements based on severity."""
        resource_map = {
            "critical": {
                "team_size": "Full SOC team + external IR support",
                "estimated_hours": "100-500 hours",
                "roles_needed": [
                    "Incident Commander",
                    "Technical Lead",
                    "Forensics Analyst",
                    "Communications Lead",
                    "Legal Counsel"
                ],
                "external_support": "Recommended"
            },
            "high": {
                "team_size": "5-8 responders",
                "estimated_hours": "40-100 hours",
                "roles_needed": [
                    "Incident Lead",
                    "Security Analysts (2-3)",
                    "System Administrators (1-2)",
                    "Communications"
                ],
                "external_support": "As needed"
            },
            "medium": {
                "team_size": "2-4 responders",
                "estimated_hours": "8-40 hours",
                "roles_needed": [
                    "Security Analyst",
                    "System Administrator"
                ],
                "external_support": "Not typically required"
            },
            "low": {
                "team_size": "1-2 responders",
                "estimated_hours": "2-8 hours",
                "roles_needed": ["Security Analyst"],
                "external_support": "Not required"
            }
        }
        
        return resource_map.get(severity, resource_map["medium"])

"""
Contexta Backend - Business Impact Agent (DAG stage 3a)

Scores operational / financial impact from the digital-twin blast radius of the
primary affected asset (``compute_blast_radius``) and the Stage 1-2 context.
"""

from typing import Dict, Any, List
import structlog

from app.agents.base import BaseAgent, Evidence
from app.agents.security import max_severity, SEVERITY_RANK

logger = structlog.get_logger()

# Assumed outage window per severity (hours) for revenue-at-risk estimates.
DOWNTIME_HOURS = {"critical": 24, "high": 8, "medium": 4, "low": 1}


class BusinessAgent(BaseAgent):
    """
    Business Impact Agent.

    Tools: ``compute_blast_radius``. Reads: analyst, intel, forensics.
    Writes ``blast_radius`` to shared state.
    """

    reads_upstream = ("analyst", "intel", "forensics")

    def __init__(self):
        super().__init__(name="Business Impact Analyst", agent_type="business")

    async def _gather_evidence(self, incident_data, state, toolkit, evidence: Evidence) -> None:
        primary = state.get("primary_asset_id") or ((state.get("scope") or {}).get("asset_ids") or [None])[0]
        asset = next((a for a in state.get("assets") or [] if a.get("id") == primary), None)
        facts: Dict[str, Any] = {"primary_asset": {k: asset.get(k) for k in (
            "id", "name", "criticality", "exposure_level", "business_unit", "daily_revenue_impact")} if asset else None}
        if primary:
            result = await toolkit.compute_blast_radius(primary)
            evidence.cite(result["ref"])
            radius = result.get("blast_radius") or {}
            facts["blast_radius"] = {
                "node_id": result.get("node_id"),
                "total_affected_assets": radius.get("total_affected_assets", 0),
                "affected_by_hop": radius.get("affected_by_hop", {}),
                "affected_by_criticality": radius.get("affected_by_criticality", {}),
                "critical_assets_at_risk": radius.get("critical_assets_at_risk", []),
                "risk_score": radius.get("risk_score"),
                "critical_paths": result.get("critical_paths", []),
            }
        evidence.facts = facts

    def _ground(self, analysis, incident_data, state, evidence):
        facts = evidence.facts
        asset = facts.get("primary_asset")
        radius = facts.get("blast_radius")
        if not asset and not radius:
            return analysis

        severity = max_severity(incident_data.get("severity"), state.get("evidence_severity")) or "medium"
        findings: List[str] = []
        impact = dict(analysis.get("impact_assessment") or {})

        if radius:
            critical = radius["critical_assets_at_risk"]
            findings.append(
                f"Blast radius: {radius['total_affected_assets']} downstream asset(s) within 3 hops"
                + (f", {len(critical)} critical ({', '.join(map(str, critical[:4]))})" if critical else "")
            )
            if radius["critical_paths"]:
                shortest = radius["critical_paths"][0]
                findings.append(f"Shortest path to a critical asset: {' -> '.join(shortest['path'])} ({shortest['hops']} hops)")
            operational = dict(impact.get("operational") or {})
            operational["blast_radius_assets"] = radius["total_affected_assets"]
            operational["critical_assets_at_risk"] = critical
            impact["operational"] = operational

        if asset:
            hours = DOWNTIME_HOURS.get(severity, 4)
            daily = float(asset.get("daily_revenue_impact") or 0.0)
            at_risk = round(daily * hours / 24.0, 2)
            findings.append(
                f"Primary asset {asset['name']} ({asset['criticality']}, {asset.get('business_unit') or 'unassigned unit'})"
                + (f": ~INR {at_risk} lakh revenue at risk over a {hours}h outage" if daily else "")
            )
            financial = dict(impact.get("financial") or {})
            if daily:
                financial["revenue_at_risk_inr_lakh"] = at_risk
                financial["assumed_outage_hours"] = hours
            impact["financial"] = financial
            if asset.get("business_unit"):
                operational = dict(impact.get("operational") or {})
                processes = list(operational.get("affected_processes") or [])
                if asset["business_unit"] not in processes:
                    processes.insert(0, asset["business_unit"])
                operational["affected_processes"] = processes
                impact["operational"] = operational

        analysis["impact_assessment"] = impact
        analysis["key_findings"] = findings + list(analysis.get("key_findings") or [])

        crown_jewel = asset and asset.get("criticality") == "payment_payroll"
        exposed_critical = radius and radius["critical_assets_at_risk"]
        impact_severity = "critical" if (crown_jewel and SEVERITY_RANK[severity] >= SEVERITY_RANK["high"]) else (
            "high" if (crown_jewel or exposed_critical) else None
        )
        analysis["severity"] = max_severity(analysis.get("severity"), impact_severity)
        return analysis

    def _enrich(self, analysis, incident_data, state):
        return self._add_business_context(analysis, incident_data, state)

    def _state_updates(self, analysis, incident_data, state, evidence):
        return {"blast_radius": evidence.facts.get("blast_radius")}

    def _add_business_context(
        self,
        analysis: Dict[str, Any],
        incident_data: Dict[str, Any],
        context: Dict[str, Any] = None
    ) -> Dict[str, Any]:
        """
        Add business-specific context and calculations.
        
        Args:
            analysis: Raw AI analysis
            incident_data: Original incident data
            context: Additional context
            
        Returns:
            Enriched analysis
        """
        context = context or {}
        
        # Add regulatory checklist based on incident type
        severity = incident_data.get("severity", "medium")
        
        regulatory_checklist = []
        
        # Common regulations to consider
        if severity in ["critical", "high"]:
            regulatory_checklist = [
                {
                    "regulation": "CERT-In (India)",
                    "requirement": "Report cyber incident within 6 hours",
                    "deadline": "6 hours from detection",
                    "contact": "incident@cert-in.org.in"
                },
                {
                    "regulation": "SEBI",
                    "requirement": "Report material cyber incidents",
                    "deadline": "As per SEBI guidelines",
                    "applicable_if": "Listed company or market infrastructure"
                },
                {
                    "regulation": "RBI",
                    "requirement": "Report cyber security incidents",
                    "deadline": "Within 2-6 hours based on severity",
                    "applicable_if": "Regulated financial entity"
                },
                {
                    "regulation": "IT Act 2000",
                    "requirement": "Data breach notification",
                    "deadline": "As per rules",
                    "applicable_if": "Personal data affected"
                }
            ]
        
        analysis["regulatory_checklist"] = regulatory_checklist
        
        # Add executive briefing template
        analysis["executive_briefing_template"] = {
            "situation": "Brief description of what happened",
            "impact": "Business impact summary",
            "actions_taken": "Immediate response actions",
            "current_status": "Current containment status",
            "next_steps": "Planned remediation steps",
            "resource_needs": "Additional resources required",
            "timeline": "Expected resolution timeline"
        }
        
        # Add stakeholder notification matrix
        analysis["stakeholder_matrix"] = {
            "immediate": [
                "CISO/Security Team",
                "IT Operations",
                "Legal/Compliance"
            ],
            "within_1_hour": [
                "Executive Leadership",
                "Affected Business Unit Heads",
                "PR/Communications (if media risk)"
            ],
            "within_24_hours": [
                "Board (if material)",
                "Customers (if data affected)",
                "Regulators (as required)"
            ]
        }
        
        return analysis

"""
Contexta Backend - Agent Orchestrator

This module coordinates multi-agent analysis and generates consensus reports.

Every agent returns the shape produced by ``BaseAgent._format_result``:
``{agent_type, agent_name, status, analysis, confidence (0-1), recommendations,
summary, generated_by, timestamp}``. The consensus reads only those keys
(legacy ``analysis_result`` / ``confidence_score`` are accepted as fallbacks).
"""

from typing import Dict, Any, List, Optional
from datetime import datetime, timezone
import asyncio
import structlog

from app.agents.analyst import AnalystAgent
from app.agents.base import BaseAgent
from app.agents.security import max_severity
from app.agents.tools import SOCInvestigationToolkit
from app.agents.intel import IntelAgent
from app.agents.forensics import ForensicsAgent
from app.agents.business import BusinessAgent
from app.agents.response import ResponseAgent

logger = structlog.get_logger()

AGENT_ORDER = ["analyst", "intel", "forensics", "business", "response"]
SEVERITY_WEIGHTS = {"low": 1, "medium": 2, "high": 3, "critical": 4}

# (stage number, agents, run in parallel?) — stage 3 is business THEN response.
DAG_STAGES = [
    (1, ["analyst"], False),
    (2, ["intel", "forensics"], True),
    (3, ["business", "response"], False),
]

# shared_state keys whose updates are appended (lists) / merged (dicts of lists).
_APPEND_KEYS = {"findings"}
_SET_UNION_KEYS = {"cve_ids"}


def new_shared_state(incident_data: Dict[str, Any], context: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    return {
        "incident_id": incident_data.get("id"),
        "context": dict(context or {}),
        "scope": {
            "asset_ids": [str(a) for a in incident_data.get("affected_assets") or []],
            "cve_ids": [],
            "source_ips": list((incident_data.get("iocs") or {}).get("ips") or []),
        },
        "upstream": {},
        "findings": [],
        "iocs": {},
        "timeline": [],
    }


def merge_state(state: Dict[str, Any], updates: Dict[str, Any]) -> None:
    """Deterministically fold one agent's ``state_updates`` into ``state``."""
    for key, value in (updates or {}).items():
        if value is None:
            continue
        if key == "upstream":
            state.setdefault("upstream", {}).update(value)
        elif key in _APPEND_KEYS:
            state.setdefault(key, []).extend(value)
        elif key in _SET_UNION_KEYS:
            state[key] = sorted(set(state.get(key) or []) | set(value))
        elif key == "iocs":
            merged = state.setdefault("iocs", {})
            for ioc_type, items in value.items():
                merged[ioc_type] = list(dict.fromkeys(list(merged.get(ioc_type) or []) + list(items or [])))
        elif key == "timeline":
            by_id = {e.get("id"): e for e in state.get("timeline") or []}
            for event in value:
                by_id.setdefault(event.get("id"), event)
            state["timeline"] = sorted(by_id.values(), key=lambda e: e.get("timestamp") or "")
        elif key == "security":
            sec = state.setdefault("security", {"injection_suspected": False, "patterns": []})
            sec["injection_suspected"] = sec["injection_suspected"] or bool(value.get("injection_suspected"))
            sec["patterns"] = sorted(set(sec["patterns"]) | set(value.get("patterns") or []))
        elif key == "evidence_severity":
            state[key] = max_severity(state.get(key), value)
        else:
            state[key] = value


# ── result accessors (tolerate legacy keys) ─────────────────────────────────

def _analysis(result: Dict[str, Any]) -> Dict[str, Any]:
    value = result.get("analysis")
    if not isinstance(value, dict):
        value = result.get("analysis_result")
    return value if isinstance(value, dict) else {}


def _confidence(result: Dict[str, Any]) -> float:
    value = result.get("confidence")
    if value is None:
        value = result.get("confidence_score")
    return BaseAgent.normalize_confidence(value)


def _succeeded(result: Dict[str, Any]) -> bool:
    return (
        isinstance(result, dict)
        and result.get("status", "success") != "error"
        and not _analysis(result).get("error")
        and bool(_analysis(result))
    )


def _text(item: Any) -> str:
    """Render a finding/recommendation/action (str or dict) as one line."""
    if isinstance(item, str):
        return item.strip()
    if isinstance(item, dict):
        for key in ("action", "recommendation", "finding", "description", "name", "summary"):
            if isinstance(item.get(key), str) and item[key].strip():
                text = item[key].strip()
                extra = [str(item[k]) for k in ("owner", "timeline") if item.get(k)]
                return f"{text} ({', '.join(extra)})" if extra else text
    return str(item).strip() if item is not None else ""


class AgentOrchestrator:
    """
    Orchestrator for multi-agent analysis.

    Coordinates the five specialized agents:
    1. Security Analyst - Initial analysis and triage
    2. Threat Intel - CTI and attribution
    3. Forensics - Evidence analysis
    4. Business Impact - Business risk assessment
    5. Response - Action planning

    Generates consensus reports with cross-agent validation.
    """

    def __init__(self):
        """Initialize all agents."""
        self.analyst = AnalystAgent()
        self.intel = IntelAgent()
        self.forensics = ForensicsAgent()
        self.business = BusinessAgent()
        self.response = ResponseAgent()

        self.agents = {
            "analyst": self.analyst,
            "intel": self.intel,
            "forensics": self.forensics,
            "business": self.business,
            "response": self.response
        }

        logger.info("Agent orchestrator initialized", agent_count=len(self.agents))

    async def full_analysis(
        self,
        incident_data: Dict[str, Any],
        context: Dict[str, Any] = None,
        db: Any = None,
        twin: Any = None,
    ) -> Dict[str, Any]:
        """
        Run the 3-stage collaborative DAG over all five agents.

        With ``db`` the agents gather read-only evidence through a
        ``SOCInvestigationToolkit``; without it they still run in DAG order on
        incident data alone.
        """
        return await self._run_dag(incident_data, AGENT_ORDER, context, db, twin, mode="full")

    async def targeted_analysis(
        self,
        incident_data: Dict[str, Any],
        agent_types: List[str],
        context: Dict[str, Any] = None,
        db: Any = None,
        twin: Any = None,
    ) -> Dict[str, Any]:
        """Run only the requested agents, still in DAG order, with a consensus over them."""
        valid = [a for a in AGENT_ORDER if a in set(agent_types)]
        unknown = [a for a in agent_types if a not in self.agents]
        if unknown:
            logger.warning("Unknown agent type requested", agent_types=unknown)
        result = await self._run_dag(incident_data, valid, context, db, twin, mode="targeted")
        result["agents_used"] = valid
        return result

    async def _run_dag(
        self,
        incident_data: Dict[str, Any],
        agent_names: List[str],
        context: Optional[Dict[str, Any]],
        db: Any,
        twin: Any,
        mode: str,
    ) -> Dict[str, Any]:
        """
        Stage 1: analyst -> Stage 2: intel || forensics -> Stage 3: business -> response.

        Agents only *read* ``shared_state``; their ``state_updates`` are merged by
        the orchestrator after each sequential agent / after each parallel stage
        (in a fixed order), so concurrent agents never race on shared state.
        """
        start_time = datetime.now(timezone.utc)
        selected = set(agent_names)
        logger.info("Starting multi-agent DAG", incident_id=incident_data.get("id"), mode=mode,
                    agents=agent_names, with_toolkit=db is not None)

        toolkit = None
        if db is not None:
            if twin is None:
                from app.twin.engine import get_twin_engine
                twin = get_twin_engine()
            toolkit = SOCInvestigationToolkit(db, twin)

        state: Dict[str, Any] = new_shared_state(incident_data, context)
        if toolkit is not None:
            scope = await toolkit.resolve_incident_scope(incident_data)
            state["scope"] = {k: scope[k] for k in ("asset_ids", "cve_ids", "source_ips")}
            state["scope_ref"] = scope["ref"]

        agent_results: Dict[str, Dict[str, Any]] = {}
        stage_log: List[Dict[str, Any]] = []
        errors = []

        for stage_no, names, parallel in DAG_STAGES:
            stage_agents = [n for n in names if n in selected]
            if not stage_agents:
                continue
            stage_start = datetime.now(timezone.utc)
            if parallel:
                results = await asyncio.gather(
                    *(self._run_agent(n, incident_data, state, toolkit) for n in stage_agents)
                )
                for name, result in zip(stage_agents, results):
                    agent_results[name] = result
                for name in stage_agents:  # merge after the whole stage, in fixed order
                    merge_state(state, agent_results[name].pop("state_updates", {}))
            else:
                for name in stage_agents:
                    result = await self._run_agent(name, incident_data, state, toolkit)
                    agent_results[name] = result
                    merge_state(state, result.pop("state_updates", {}))
            stage_log.append({
                "stage": stage_no,
                "agents": stage_agents,
                "mode": "parallel" if parallel and len(stage_agents) > 1 else "sequential",
                "duration_seconds": round((datetime.now(timezone.utc) - stage_start).total_seconds(), 4),
            })

        for name in agent_names:
            result = agent_results.get(name)
            if result is not None and not _succeeded(result):
                errors.append({"agent": name, "error": _analysis(result).get("analysis") or "analysis failed"})

        consensus = self._generate_consensus(agent_results, incident_data, total_agents=len(agent_names))
        consensus["prompt_injection_suspected"] = bool((state.get("security") or {}).get("injection_suspected"))
        consensus["actions_requiring_approval"] = [
            a for a in _analysis(agent_results.get("response", {})).get("immediate_actions") or []
            if isinstance(a, dict) and a.get("requires_approval")
        ]
        tool_calls = list(toolkit.call_log) if toolkit else []
        consensus["tool_calls"] = len(tool_calls)
        duration = (datetime.now(timezone.utc) - start_time).total_seconds()

        return {
            "incident_id": incident_data.get("id"),
            "analysis_timestamp": start_time.isoformat(),
            "analysis_duration_seconds": duration,
            "generated_by": self._generated_by(agent_results),
            "agent_results": {n: agent_results[n] for n in agent_names if n in agent_results},
            "analyses": [self._summary_row(n, agent_results[n]) for n in agent_names if n in agent_results],
            "consensus_report": consensus,
            "evidence_refs": {n: agent_results[n].get("evidence_refs", []) for n in agent_names if n in agent_results},
            "tool_calls": tool_calls,
            "dag": {"stages": stage_log, "shared_state": state},
            "errors": errors or None,
        }

    async def _run_agent(self, name: str, incident_data: Dict[str, Any], state: Dict[str, Any], toolkit) -> Dict[str, Any]:
        agent = self.agents[name]
        try:
            return await agent.analyze(incident_data, state, toolkit)
        except Exception as e:  # keep the DAG going; downstream sees no upstream entry
            logger.error("Agent analysis failed", agent=name, error=str(e))
            result = agent._format_result({"error": True, "analysis": f"Analysis failed: {e}",
                                           "summary": f"{agent.name} failed", "confidence": 0})
            result.update({"evidence_refs": [], "state_updates": {}})
            return result

    # ── consensus ───────────────────────────────────────────────────────────

    @staticmethod
    def _generated_by(agent_results: Dict[str, Dict[str, Any]]) -> str:
        sources = {r.get("generated_by", "fallback") for r in agent_results.values()}
        if sources == {"gemini"}:
            return "gemini"
        if "gemini" in sources:
            return "mixed"
        return "fallback"

    @staticmethod
    def _summary_row(name: str, result: Dict[str, Any]) -> Dict[str, Any]:
        """Lightweight per-agent row (the shape existing frontend views read)."""
        return {
            "agent_type": name,
            "agent_name": result.get("agent_name"),
            "status": "success" if _succeeded(result) else "error",
            "confidence_score": _confidence(result),
            "recommendations": [_text(r) for r in result.get("recommendations") or [] if _text(r)][:5],
            "summary": result.get("summary") or _analysis(result).get("summary") or "",
            "generated_by": result.get("generated_by", "fallback"),
            "severity": result.get("severity"),
            "evidence_refs": list(result.get("evidence_refs") or []),
        }

    def _generate_consensus(
        self,
        agent_results: Dict[str, Dict[str, Any]],
        incident_data: Dict[str, Any],
        total_agents: Optional[int] = None,
    ) -> Dict[str, Any]:
        """
        Build the consensus report from the agents that succeeded.

        - severity: highest of the incident's own severity and each agent's
          severity signal (conservative)
        - confidence_score: mean confidence (0-1) of successful agents
        - key_findings / prioritized_recommendations / immediate_actions:
          compiled from each agent's own output fields
        """
        total = total_agents if total_agents is not None else len(agent_results)
        reporting = {name: r for name, r in agent_results.items() if _succeeded(r)}

        confidences = [_confidence(r) for r in reporting.values()]
        avg_confidence = sum(confidences) / len(confidences) if confidences else 0.0

        severity_signals = [incident_data.get("severity")]
        for result in reporting.values():
            analysis = _analysis(result)
            severity_signals += [
                analysis.get("severity"),
                analysis.get("severity_assessment"),
                analysis.get("response_priority"),
            ]
        consensus_severity = self._calculate_consensus_severity(severity_signals)

        agreement = self._calculate_agreement(reporting, total)

        return {
            "consensus_severity": consensus_severity,
            "threat_level": self._calculate_threat_level(reporting, incident_data),
            "confidence_score": round(avg_confidence, 4),
            "confidence_percent": round(avg_confidence * 100, 1),
            "agents_reporting": len(reporting),
            "total_agents": total,
            "agents": {
                name: {
                    "status": "success" if name in reporting else "error",
                    "confidence": _confidence(r),
                    "generated_by": r.get("generated_by", "fallback"),
                }
                for name, r in agent_results.items()
            },
            "executive_summary": self._generate_executive_summary(reporting, incident_data, consensus_severity),
            "key_findings": self._compile_key_findings(reporting),
            "prioritized_recommendations": self._generate_recommendations(reporting),
            "agent_agreement": agreement,
            "escalation_required": consensus_severity in ["critical", "high"] or any(
                _analysis(r).get("escalation_required") is True for r in reporting.values()
            ),
            "immediate_actions": self._get_immediate_actions(reporting),
        }

    @staticmethod
    def _calculate_consensus_severity(severities: List[Any]) -> str:
        """Highest recognised severity (conservative); "medium" if none."""
        best = None
        for sev in severities:
            raw = getattr(sev, "value", sev)  # accept enums (e.g. IncidentSeverity)
            key = str(raw).strip().lower() if raw is not None else ""
            if key in SEVERITY_WEIGHTS and (best is None or SEVERITY_WEIGHTS[key] > SEVERITY_WEIGHTS[best]):
                best = key
        return best or "medium"

    @staticmethod
    def _calculate_threat_level(
        agent_results: Dict[str, Dict[str, Any]],
        incident_data: Dict[str, Any]
    ) -> str:
        """Overall threat level from intel actor type, business impact, then severity."""
        intel = _analysis(agent_results.get("intel", {}))
        actor = intel.get("threat_actor") or intel.get("threat_actor_assessment") or {}
        if isinstance(actor, dict):
            actor_type = str(actor.get("type") or actor.get("sophistication") or "").lower()
            if actor_type in ("apt", "nation_state"):
                return "extreme"
            if actor_type in ("cybercrime", "organized_crime"):
                return "severe"

        business = _analysis(agent_results.get("business", {}))
        impact = business.get("impact_assessment") or {}
        if isinstance(impact, dict):
            overall = str(impact.get("overall") or "").lower()
            reputational = impact.get("reputational") or {}
            risk_level = str(reputational.get("risk_level") or "").lower() if isinstance(reputational, dict) else ""
            if overall == "catastrophic":
                return "extreme"
            if overall == "major" or risk_level == "high":
                return "severe"

        severity = incident_data.get("severity", "medium")
        severity = str(getattr(severity, "value", severity)).lower()
        return {
            "critical": "severe",
            "high": "elevated",
            "medium": "moderate",
            "low": "guarded",
        }.get(severity, "moderate")

    @staticmethod
    def _generate_executive_summary(
        agent_results: Dict[str, Dict[str, Any]],
        incident_data: Dict[str, Any],
        consensus_severity: str
    ) -> str:
        """One line per reporting agent, led by the consensus severity."""
        incident_type = str(incident_data.get("type") or "security incident").replace("_", " ")
        parts = [
            f"A {consensus_severity.upper()} severity {incident_type} was analyzed by "
            f"{len(agent_results)} agent(s)."
        ]
        labels = {
            "analyst": "Technical analysis",
            "intel": "Threat intelligence",
            "forensics": "Forensics",
            "business": "Business impact",
            "response": "Response",
        }
        for name in AGENT_ORDER:
            if name not in agent_results:
                continue
            result = agent_results[name]
            summary = result.get("summary") or _analysis(result).get("summary")
            if name == "intel":
                actor = _analysis(result).get("threat_actor") or {}
                if isinstance(actor, dict) and actor.get("name") and actor.get("name") != "Unknown":
                    summary = f"Likely actor {actor['name']}. {summary or ''}".strip()
            if summary:
                parts.append(f"{labels[name]}: {str(summary)[:240]}")
        return " ".join(parts)

    @staticmethod
    def _agent_findings(name: str, analysis: Dict[str, Any]) -> List[str]:
        """Pull the most informative findings from each agent's own schema."""
        findings: List[str] = []
        key_findings = analysis.get("key_findings")
        if isinstance(key_findings, list):
            findings += [_text(f) for f in key_findings]

        if name == "intel":
            actor = analysis.get("threat_actor") or {}
            if isinstance(actor, dict) and actor.get("name"):
                findings.append(f"Threat actor: {actor['name']} ({actor.get('type', 'unknown')}, {actor.get('motivation', 'unknown')} motivation)")
            techniques = (analysis.get("ttps") or {}).get("techniques") if isinstance(analysis.get("ttps"), dict) else None
            if techniques:
                findings.append(f"MITRE ATT&CK techniques: {', '.join(map(str, techniques[:6]))}")
            if analysis.get("campaign_analysis"):
                findings.append(str(analysis["campaign_analysis"]))
        elif name == "forensics":
            for key, label in (("root_cause", "Root cause"), ("entry_point", "Entry point"), ("dwell_time_estimate", "Dwell time")):
                if analysis.get(key):
                    findings.append(f"{label}: {analysis[key]}")
        elif name == "business":
            impact = analysis.get("impact_assessment") or {}
            financial = impact.get("financial") if isinstance(impact, dict) else None
            if isinstance(financial, dict) and financial.get("estimated_loss"):
                findings.append(f"Estimated financial loss: {financial['estimated_loss']}")
            operational = impact.get("operational") if isinstance(impact, dict) else None
            if isinstance(operational, dict) and operational.get("downtime_estimate"):
                findings.append(f"Downtime: {operational['downtime_estimate']}")
        elif name == "response":
            if analysis.get("response_priority"):
                findings.append(f"Response priority: {analysis['response_priority']}")
        elif name == "analyst" and analysis.get("threat_classification"):
            findings.insert(0, f"Classification: {analysis['threat_classification']}")

        if not findings and analysis.get("summary"):
            findings.append(str(analysis["summary"]))
        return [f for f in findings if f]

    def _compile_key_findings(self, agent_results: Dict[str, Dict[str, Any]]) -> List[Dict[str, Any]]:
        """Top findings: up to 3 per agent, interleaved by agent, highest confidence first."""
        per_agent = []
        for name in AGENT_ORDER:
            if name in agent_results:
                result = agent_results[name]
                conf = _confidence(result)
                per_agent.append([
                    {"source": name, "finding": f, "confidence": conf}
                    for f in self._agent_findings(name, _analysis(result))[:3]
                ])
        findings: List[Dict[str, Any]] = []
        for rank in range(3):  # every agent's best finding before anyone's second
            batch = [items[rank] for items in per_agent if len(items) > rank]
            batch.sort(key=lambda x: x["confidence"], reverse=True)
            findings += batch
        return findings[:12]

    @staticmethod
    def _generate_recommendations(agent_results: Dict[str, Dict[str, Any]]) -> List[Dict[str, Any]]:
        """Response first (immediate), then forensics, analyst, intel, business; de-duplicated."""
        plan = [
            ("response", "immediate", 5),
            ("forensics", "investigation", 3),
            ("analyst", "containment", 3),
            ("intel", "threat_intel", 2),
            ("business", "business", 2),
        ]
        seen = set()
        recommendations: List[Dict[str, Any]] = []
        for source, category, limit in plan:
            result = agent_results.get(source)
            if not result:
                continue
            recs = result.get("recommendations") or _analysis(result).get("recommendations") or []
            added = 0
            for rec in recs:
                text = _text(rec)
                key = text.lower()
                if not text or key in seen:
                    continue
                seen.add(key)
                recommendations.append({
                    "priority": len(recommendations) + 1,
                    "recommendation": text,
                    "source": source,
                    "category": category,
                })
                added += 1
                if added >= limit:
                    break
        return recommendations

    @staticmethod
    def _calculate_agreement(reporting: Dict[str, Dict[str, Any]], total_agents: int) -> Dict[str, Any]:
        """Share of requested agents that produced a usable analysis."""
        if total_agents <= 0:
            return {"level": "N/A", "score": 0.0, "agents_reporting": 0, "total_agents": 0}
        score = len(reporting) / total_agents
        level = "high" if score >= 0.9 else "moderate" if score >= 0.7 else "low"
        if total_agents == 1:
            level = "single_agent"
        return {
            "level": level,
            "score": round(score, 2),
            "agents_reporting": len(reporting),
            "total_agents": total_agents,
        }

    @staticmethod
    def _get_immediate_actions(agent_results: Dict[str, Dict[str, Any]]) -> List[str]:
        """Response agent's immediate actions, else its containment phase, else a default."""
        analysis = _analysis(agent_results.get("response", {}))
        actions = [_text(a) for a in analysis.get("immediate_actions") or [] if _text(a)]
        if not actions:
            phases = analysis.get("response_phases") or {}
            containment = phases.get("phase_2_containment") or {} if isinstance(phases, dict) else {}
            actions = [_text(a) for a in containment.get("actions") or [] if _text(a)]
        return actions[:6] or [
            "Acknowledge and triage incident",
            "Assess immediate risk",
            "Implement initial containment",
            "Begin evidence collection",
        ]


# Singleton instance for reuse
_orchestrator: Optional[AgentOrchestrator] = None


def get_orchestrator() -> AgentOrchestrator:
    """Get or create the agent orchestrator singleton."""
    global _orchestrator
    if _orchestrator is None:
        _orchestrator = AgentOrchestrator()
    return _orchestrator

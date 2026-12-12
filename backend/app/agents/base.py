"""
Contexta Backend - Base Agent

Every SOC agent runs the same pipeline (``BaseAgent.analyze``):

1. **gather evidence** — subclass hook calling read-only ``SOCInvestigationToolkit``
   tools and reading upstream agents' outputs from ``shared_state``; every source
   used is recorded in ``evidence_refs`` (``"tool:<n>"`` / ``"agent:<name>"``)
2. **ask the model** — only *trusted* structured fields go into the prompt body;
   incident text, IOCs, log messages and upstream free text go in
   ``<untrusted_telemetry>`` blocks (``app.agents.security``)
3. **ground** — subclass hook that writes evidence-derived facts into the
   analysis (works identically with or without Gemini)
4. **sanitize** — severity validated and never below the trusted floor
   (incident severity / evidence severity), confidence in [0, 1], destructive
   actions flagged ``requires_approval``
5. **report** — standard result + ``evidence_refs`` + ``state_updates`` that the
   orchestrator merges into ``shared_state`` for downstream stages
"""

from abc import ABC
from dataclasses import dataclass, field
from typing import Dict, Any, List, Optional
from datetime import datetime
import json
import structlog

from app.agents.security import (
    SEVERITY_RANK,
    build_untrusted_context,
    detect_prompt_injection,
    max_severity,
    normalize_severity,
    sanitize_agent_output,
    sanitize_text,
)
from app.services.gemini_service import gemini_service

logger = structlog.get_logger()

# Incident fields that come from our own database schema (not free text).
TRUSTED_INCIDENT_FIELDS = ("id", "severity", "status", "type", "created_at")


@dataclass
class Evidence:
    """What an agent gathered: citations, trusted facts, and untrusted text."""
    refs: List[str] = field(default_factory=list)
    facts: Dict[str, Any] = field(default_factory=dict)
    untrusted: Dict[str, Any] = field(default_factory=dict)

    def cite(self, ref: Optional[str]) -> None:
        if ref and ref not in self.refs:
            self.refs.append(ref)


class BaseAgent(ABC):
    """
    Base class for SOC agents. Subclasses override the hooks
    ``_gather_evidence``, ``_ground``, ``_enrich`` and ``_state_updates``.
    """

    #: upstream agents whose ``shared_state["upstream"]`` entries this agent reads
    reads_upstream: tuple = ()

    def __init__(self, name: str, agent_type: str):
        self.name = name
        self.agent_type = agent_type
        self._gemini = gemini_service

    # ── pipeline ────────────────────────────────────────────────────────────

    async def analyze(
        self,
        incident_data: Dict[str, Any],
        shared_state: Optional[Dict[str, Any]] = None,
        toolkit: Any = None,
    ) -> Dict[str, Any]:
        """
        Run this agent's DAG step.

        Args:
            incident_data: Incident details
            shared_state: Accumulated DAG state (scope, findings, IOCs, timeline,
                blast radius, upstream agent summaries). Read-only here — return
                changes via ``state_updates``. A plain context dict is accepted.
            toolkit: Optional ``SOCInvestigationToolkit`` for read-only evidence.

        Returns:
            Standard result (see ``_format_result``) plus ``evidence_refs``,
            ``severity`` and ``state_updates``.
        """
        state = shared_state if isinstance(shared_state, dict) else {}
        logger.info(f"{self.agent_type.capitalize()} agent starting analysis",
                    incident_id=incident_data.get("id"), has_toolkit=toolkit is not None)

        evidence = Evidence()
        if toolkit is not None:
            try:
                await self._gather_evidence(incident_data, state, toolkit, evidence)
            except Exception as e:  # tools never raise, but hooks might
                logger.warning("Evidence gathering failed", agent=self.agent_type, error=str(e))
        upstream = state.get("upstream") or {}
        for name in self.reads_upstream:
            if name in upstream:
                evidence.cite(f"agent:{name}")

        untrusted_fields = self._untrusted_fields(incident_data, state, evidence)
        injection_flags = sorted({
            flag for value in untrusted_fields.values() for flag in detect_prompt_injection(value)
        })

        raw = await self._call_gemini(
            self._trusted_incident(incident_data),
            self._trusted_context(state, evidence),
            build_untrusted_context(untrusted_fields),
            self._fallback_incident(incident_data),
        )

        model_severity = normalize_severity(raw.get("severity")) or normalize_severity(raw.get("severity_assessment"))
        grounded = self._ground(dict(raw), incident_data, state, evidence)
        enriched = self._enrich(grounded, incident_data, state)
        if injection_flags:
            enriched["untrusted_input_flags"] = injection_flags

        floor = max_severity(incident_data.get("severity"), state.get("evidence_severity"))
        sanitized = sanitize_agent_output(enriched, floor_severity=floor)
        if model_severity and SEVERITY_RANK[model_severity] < SEVERITY_RANK[sanitized["severity"]]:
            # Audit trail: the model asked for less than evidence/floor allows.
            sanitized["model_severity_overridden"] = {"requested": model_severity, "final": sanitized["severity"]}

        result = self._format_result(sanitized)
        result["severity"] = sanitized["severity"]
        result["evidence_refs"] = list(evidence.refs)
        result["state_updates"] = self._base_state_updates(sanitized, injection_flags)
        try:
            result["state_updates"].update(self._state_updates(sanitized, incident_data, state, evidence) or {})
        except Exception as e:
            logger.warning("State update hook failed", agent=self.agent_type, error=str(e))
        return result

    # ── hooks (override in subclasses) ──────────────────────────────────────

    async def _gather_evidence(self, incident_data, state, toolkit, evidence: Evidence) -> None:
        """Call toolkit methods; ``evidence.cite(result["ref"])`` for each one used."""

    def _ground(self, analysis: Dict[str, Any], incident_data, state, evidence: Evidence) -> Dict[str, Any]:
        """Write evidence-derived facts into the analysis."""
        return analysis

    def _enrich(self, analysis: Dict[str, Any], incident_data, state) -> Dict[str, Any]:
        """Agent-specific static enrichment (checklists, plans, mappings)."""
        return analysis

    def _state_updates(self, analysis: Dict[str, Any], incident_data, state, evidence: Evidence) -> Dict[str, Any]:
        """Extra keys to merge into ``shared_state`` for downstream agents."""
        return {}

    # ── prompt inputs ───────────────────────────────────────────────────────

    @staticmethod
    def _trusted_incident(incident_data: Dict[str, Any]) -> Dict[str, Any]:
        trusted = {k: incident_data.get(k) for k in TRUSTED_INCIDENT_FIELDS if incident_data.get(k) is not None}
        trusted["affected_asset_count"] = len(incident_data.get("affected_assets") or [])
        return trusted

    def _trusted_context(self, state: Dict[str, Any], evidence: Evidence) -> Dict[str, Any]:
        """Structured, non-free-text facts: tool numbers and upstream scores."""
        upstream = state.get("upstream") or {}
        return {
            "agent_role": self.name,
            "evidence_facts": evidence.facts,
            "upstream_scores": {
                name: {"severity": u.get("severity"), "confidence": u.get("confidence")}
                for name, u in upstream.items() if name in self.reads_upstream
            },
            "evidence_refs": evidence.refs,
        }

    def _untrusted_fields(self, incident_data: Dict[str, Any], state: Dict[str, Any], evidence: Evidence) -> Dict[str, Any]:
        upstream = state.get("upstream") or {}
        upstream_notes = {
            name: {"summary": u.get("summary"), "key_findings": u.get("key_findings")}
            for name, u in upstream.items() if name in self.reads_upstream
        }
        fields = {
            "incident_title": incident_data.get("title"),
            "incident_description": incident_data.get("description"),
            "incident_iocs": json.dumps(incident_data.get("iocs") or {}, default=str) if incident_data.get("iocs") else None,
            "upstream_agent_notes": json.dumps(upstream_notes, default=str) if upstream_notes else None,
        }
        fields.update(evidence.untrusted)
        return fields

    @staticmethod
    def _fallback_incident(incident_data: Dict[str, Any]) -> Dict[str, Any]:
        """Incident for the offline fallback: title reduced to safe display text."""
        out = {k: incident_data.get(k) for k in TRUSTED_INCIDENT_FIELDS}
        out["title"] = sanitize_text(incident_data.get("title") or "Security Incident", 120)
        return out

    async def _call_gemini(
        self,
        incident_data: Dict[str, Any],
        context: Dict[str, Any] = None,
        untrusted_context: Optional[str] = None,
        fallback_incident: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        try:
            return await self._gemini.analyze_for_agent(
                self.agent_type,
                incident_data,
                context,
                untrusted_context=untrusted_context,
                fallback_incident=fallback_incident,
            )
        except Exception as e:
            logger.error(f"{self.name} analysis failed", agent=self.agent_type, error=str(e))
            return {
                "agent_type": self.agent_type,
                "analysis": f"Analysis failed: {str(e)}",
                "summary": f"{self.name} analysis failed",
                "confidence": 0,
                "recommendations": [],
                "generated_by": "fallback",
                "error": True
            }

    # ── result shape ────────────────────────────────────────────────────────

    def _base_state_updates(self, analysis: Dict[str, Any], injection_flags: List[str]) -> Dict[str, Any]:
        updates: Dict[str, Any] = {
            "upstream": {
                self.agent_type: {
                    "summary": analysis.get("summary"),
                    "severity": analysis.get("severity"),
                    "confidence": analysis.get("confidence"),
                    "key_findings": list(analysis.get("key_findings") or [])[:5],
                    "recommendations": list(analysis.get("recommendations") or [])[:5],
                    "generated_by": analysis.get("generated_by"),
                }
            },
            "findings": [
                {"agent": self.agent_type, "finding": f} for f in list(analysis.get("key_findings") or [])[:5]
            ],
        }
        if injection_flags:
            updates["security"] = {"injection_suspected": True, "patterns": injection_flags}
        return updates

    @staticmethod
    def normalize_confidence(value: Any) -> float:
        """Confidence as a 0-1 fraction (agents report 0-100; 0-1 is passed through)."""
        if isinstance(value, bool) or value is None:
            return 0.0
        try:
            number = float(value)
        except (TypeError, ValueError):
            return 0.0
        if number != number:  # NaN
            return 0.0
        if number > 1.0:
            number /= 100.0
        return round(max(0.0, min(1.0, number)), 4)

    def _format_result(
        self,
        analysis: Dict[str, Any],
        confidence: float = None,
        recommendations: list = None
    ) -> Dict[str, Any]:
        """
        Format an agent result in the single shape the orchestrator consumes.

        Keys: ``analysis`` (the agent's structured output), ``confidence``
        (0-1), ``confidence_score`` (same 0-1 value, kept for existing
        frontend consumers), ``recommendations``, ``summary``, ``status``
        ("success" | "error"), ``generated_by`` ("gemini" | "fallback").
        """
        if not isinstance(analysis, dict):
            analysis = {"summary": str(analysis)}

        is_error = analysis.get("error") is True
        conf = self.normalize_confidence(confidence if confidence is not None else analysis.get("confidence"))
        recs = recommendations if recommendations is not None else analysis.get("recommendations") or []
        generated_by = analysis.get("generated_by") or (
            "gemini" if analysis.get("source") == "gemini" else "fallback"
        )
        summary = analysis.get("summary")
        if not isinstance(summary, str):
            summary = analysis.get("analysis") if isinstance(analysis.get("analysis"), str) else ""

        return {
            "agent_type": self.agent_type,
            "agent_name": self.name,
            "status": "error" if is_error else "success",
            "analysis": analysis,
            "confidence": conf,
            "confidence_score": conf,
            "recommendations": list(recs) if isinstance(recs, (list, tuple)) else [recs],
            "summary": summary,
            "generated_by": generated_by,
            "timestamp": datetime.utcnow().isoformat()
        }

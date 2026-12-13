"""
Contexta Backend - Agent execution telemetry.

Everything here is measured from persisted ``incident_analyses`` rows (one row per
agent per orchestrator run, plus one ``consensus`` row per run). Nothing is
estimated: an agent that has never run reports ``state="idle"`` and ``null`` rates.
"""

from datetime import datetime, timedelta
from typing import Any, Dict, Iterable, List, Optional

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.incident import Incident, IncidentAnalysis

CONSENSUS_ROW = "consensus"
WINDOW_RUNS = 50  # success rate / confidence are computed over each agent's last N runs


def _iso(value: Optional[datetime]) -> Optional[str]:
    # Timestamps are stored as naive UTC; mark them so browsers convert correctly.
    return f"{value.isoformat()}Z" if value else None


def _mean(values: List[float], digits: int = 1) -> Optional[float]:
    return round(sum(values) / len(values), digits) if values else None


class AgentTelemetryService:
    """Read-only aggregation of agent runs."""

    def __init__(self, db: AsyncSession):
        self.db = db

    async def _recent(self, agent_type: str, limit: int) -> list:
        rows = await self.db.execute(
            select(IncidentAnalysis, Incident.title)
            .join(Incident, Incident.id == IncidentAnalysis.incident_id)
            .where(IncidentAnalysis.agent_type == agent_type)
            .order_by(IncidentAnalysis.created_at.desc())
            .limit(limit)
        )
        return list(rows.all())

    async def per_agent(self, agent_types: Iterable[str]) -> Dict[str, Dict[str, Any]]:
        agent_types = list(agent_types)
        totals = dict((await self.db.execute(
            select(IncidentAnalysis.agent_type, func.count(IncidentAnalysis.id))
            .where(IncidentAnalysis.agent_type.in_(agent_types))
            .group_by(IncidentAnalysis.agent_type)
        )).all())

        telemetry: Dict[str, Dict[str, Any]] = {}
        for agent_type in agent_types:
            rows = await self._recent(agent_type, WINDOW_RUNS)
            stored = [(r.analysis_result or {}) for r, _ in rows]
            ok = [s.get("status") == "success" for s in stored]
            latest, latest_title = rows[0] if rows else (None, None)
            last = stored[0] if stored else {}
            telemetry[agent_type] = {
                "state": "idle" if not rows else ("operational" if ok[0] else "error"),
                "runs_total": int(totals.get(agent_type, 0)),
                "window_runs": len(rows),
                "success_rate": round(sum(ok) / len(ok), 4) if ok else None,
                "failed_runs": len(ok) - sum(ok),
                "llm_runs": sum(1 for s in stored if s.get("generated_by") == "gemini"),
                "fallback_runs": sum(1 for s in stored if s.get("generated_by") == "fallback"),
                "avg_confidence_percent": _mean([float(r.confidence_score or 0.0) for r, _ in rows]),
                "last_run_at": _iso(latest.created_at) if latest else None,
                "last_status": last.get("status"),
                "last_generated_by": last.get("generated_by"),
                "last_summary": last.get("summary"),
                "last_incident_id": str(latest.incident_id) if latest else None,
                "last_incident_title": latest_title,
            }
        return telemetry

    async def summary(self) -> Dict[str, Any]:
        total = await self.db.scalar(
            select(func.count(IncidentAnalysis.id)).where(IncidentAnalysis.agent_type == CONSENSUS_ROW)
        )
        last_24h = await self.db.scalar(
            select(func.count(IncidentAnalysis.id)).where(
                IncidentAnalysis.agent_type == CONSENSUS_ROW,
                IncidentAnalysis.created_at >= datetime.utcnow() - timedelta(hours=24),
            )
        )
        rows = await self._recent(CONSENSUS_ROW, WINDOW_RUNS)
        durations = [
            float(d) for d in ((r.analysis_result or {}).get("analysis_duration_seconds") for r, _ in rows)
            if isinstance(d, (int, float))
        ]
        return {
            "runs_total": int(total or 0),
            "runs_last_24h": int(last_24h or 0),
            "avg_duration_seconds": _mean(durations, 3),
            "last_run_at": _iso(rows[0][0].created_at) if rows else None,
        }

    async def recent_activity(self, agent_types: Iterable[str], limit: int = 25) -> List[Dict[str, Any]]:
        """Newest agent outputs across all incidents (the real collaboration log)."""
        rows = (await self.db.execute(
            select(IncidentAnalysis, Incident.title)
            .join(Incident, Incident.id == IncidentAnalysis.incident_id)
            .where(IncidentAnalysis.agent_type.in_([*agent_types, CONSENSUS_ROW]))
            .order_by(IncidentAnalysis.created_at.desc())
            .limit(limit)
        )).all()
        activity = []
        for row, title in rows:
            stored = row.analysis_result or {}
            summary = stored.get("summary")
            if row.agent_type == CONSENSUS_ROW:
                used = stored.get("agents_used") or []
                summary = f"Consensus from {len(used)} agent(s)"
            activity.append({
                "id": str(row.id),
                "run_id": stored.get("run_id"),
                "agent_type": row.agent_type,
                "status": stored.get("status") or ("success" if row.agent_type == CONSENSUS_ROW else None),
                "generated_by": stored.get("generated_by"),
                "summary": summary,
                "confidence_percent": float(row.confidence_score or 0.0),
                "incident_id": str(row.incident_id),
                "incident_title": title,
                "created_at": _iso(row.created_at),
            })
        return activity

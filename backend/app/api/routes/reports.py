"""
Contexta Backend - Security Reports & Export Routes

Aggregates live operational metrics directly from database tables (incidents,
risks, assets, security_logs, and ledger_blocks) and exports CSV/JSON reports.
"""

import csv
import io
import json
from datetime import datetime
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.jwt import TokenData, get_current_active_user
from app.database import get_db
from app.models.asset import Asset, AssetCriticality
from app.models.incident import Incident, IncidentAnalysis, IncidentSeverity, IncidentStatus
from app.models.log import LogSeverity, SecurityLog
from app.models.risk import Risk
from app.services.ledger_service import LedgerService

router = APIRouter()


async def _build_summary(db: AsyncSession) -> Dict[str, Any]:
    # Incidents aggregation
    inc_rows = list((await db.execute(select(Incident))).scalars().all())
    inc_total = len(inc_rows)
    closed_statuses = {IncidentStatus.RESOLVED, IncidentStatus.CLOSED}
    inc_resolved_rows = [i for i in inc_rows if i.status in closed_statuses]
    inc_resolved = len(inc_resolved_rows)
    inc_open = inc_total - inc_resolved

    inc_by_severity = {sev.value: 0 for sev in IncidentSeverity}
    for inc in inc_rows:
        sev_key = inc.severity.value if isinstance(inc.severity, IncidentSeverity) else str(inc.severity).lower()
        inc_by_severity[sev_key] = inc_by_severity.get(sev_key, 0) + 1

    # Mean time to resolve (seconds) from real created_at -> resolved_at
    resolve_deltas: List[float] = []
    for inc in inc_resolved_rows:
        if inc.resolved_at and inc.created_at and inc.resolved_at >= inc.created_at:
            resolve_deltas.append((inc.resolved_at - inc.created_at).total_seconds())
    mttr_seconds: Optional[float] = (
        round(sum(resolve_deltas) / len(resolve_deltas), 2) if resolve_deltas else None
    )

    # Mean time to detect / first-triage (seconds) from IncidentAnalysis timestamps when present
    analysis_rows = (
        await db.execute(
            select(IncidentAnalysis.incident_id, func.min(IncidentAnalysis.created_at))
            .group_by(IncidentAnalysis.incident_id)
        )
    ).all()
    first_analysis_by_inc = {aid: ts for aid, ts in analysis_rows if ts is not None}
    detect_deltas: List[float] = []
    for inc in inc_rows:
        first_analysis = first_analysis_by_inc.get(inc.id)
        if first_analysis and inc.created_at and first_analysis >= inc.created_at:
            detect_deltas.append((first_analysis - inc.created_at).total_seconds())
    mttd_seconds: Optional[float] = (
        round(sum(detect_deltas) / len(detect_deltas), 2) if detect_deltas else None
    )

    # Risks aggregation
    risk_rows = list((await db.execute(select(Risk))).scalars().all())
    risk_total = len(risk_rows)
    risk_crit = sum(1 for r in risk_rows if (r.bwvs_score or 0) >= 80)
    risk_high = sum(1 for r in risk_rows if 60 <= (r.bwvs_score or 0) < 80)
    risk_med = sum(1 for r in risk_rows if 40 <= (r.bwvs_score or 0) < 60)
    risk_low = risk_total - risk_crit - risk_high - risk_med
    avg_bwvs = (
        round(sum(float(r.bwvs_score or 0.0) for r in risk_rows) / risk_total, 2)
        if risk_total
        else 0.0
    )

    # Assets aggregation
    asset_rows = list((await db.execute(select(Asset))).scalars().all())
    asset_total = len(asset_rows)
    assets_by_criticality = {c.value: 0 for c in AssetCriticality}
    for asset in asset_rows:
        crit_key = (
            asset.criticality.value
            if isinstance(asset.criticality, AssetCriticality)
            else str(asset.criticality).lower()
        )
        assets_by_criticality[crit_key] = assets_by_criticality.get(crit_key, 0) + 1
    total_daily_revenue_impact = round(
        sum(float(a.daily_revenue_impact or 0.0) for a in asset_rows), 2
    )

    # Security logs aggregation
    log_total = int((await db.execute(select(func.count(SecurityLog.id)))).scalar() or 0)
    logs_by_severity = {sev.value: 0 for sev in LogSeverity}
    log_sev_rows = await db.execute(
        select(SecurityLog.severity, func.count(SecurityLog.id)).group_by(SecurityLog.severity)
    )
    for sev, cnt in log_sev_rows.all():
        key = sev.value if isinstance(sev, LogSeverity) else str(sev).lower()
        logs_by_severity[key] = int(cnt or 0)

    # Ledger verification summary
    ledger_service = LedgerService(db)
    ledger_check = await ledger_service.verify_chain()
    ledger_count = await ledger_service.count_blocks()

    return {
        "generated_at": datetime.utcnow().isoformat() + "Z",
        "incidents": {
            "total": inc_total,
            "open": inc_open,
            "resolved": inc_resolved,
            "by_severity": inc_by_severity,
            "mttd_seconds": mttd_seconds,
            "mttr_seconds": mttr_seconds,
        },
        "risks": {
            "total": risk_total,
            "by_severity": {
                "critical": risk_crit,
                "high": risk_high,
                "medium": risk_med,
                "low": risk_low,
            },
            "average_bwvs": avg_bwvs,
        },
        "assets": {
            "total": asset_total,
            "by_criticality": assets_by_criticality,
            "total_daily_revenue_impact": total_daily_revenue_impact,
        },
        "security_logs": {
            "total": log_total,
            "by_severity": logs_by_severity,
        },
        "ledger_blocks": {
            "count": ledger_count,
            "valid": bool(ledger_check.get("valid", False)),
            "blocks_verified": int(ledger_check.get("blocks_verified", 0)),
        },
    }


@router.get("/summary")
async def get_reports_summary(
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    """Return live aggregated SOC metrics sourced directly from database tables."""
    return await _build_summary(db)


@router.get("/export")
async def export_reports(
    format: str = Query("json", pattern="^(json|csv)$"),
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """Export aggregated summary and recent incidents/risks as JSON or CSV."""
    summary = await _build_summary(db)

    recent_incidents = list(
        (await db.execute(select(Incident).order_by(Incident.created_at.desc()).limit(50)))
        .scalars()
        .all()
    )
    top_risks = list(
        (await db.execute(select(Risk).order_by(Risk.bwvs_score.desc()).limit(50)))
        .scalars()
        .all()
    )

    if format == "json":
        payload = {
            "summary": summary,
            "recent_incidents": [
                {
                    "id": str(inc.id),
                    "title": inc.title,
                    "severity": inc.severity.value if hasattr(inc.severity, "value") else str(inc.severity),
                    "status": inc.status.value if hasattr(inc.status, "value") else str(inc.status),
                    "created_at": inc.created_at.isoformat() if inc.created_at else None,
                    "resolved_at": inc.resolved_at.isoformat() if inc.resolved_at else None,
                }
                for inc in recent_incidents
            ],
            "top_risks": [
                {
                    "id": str(r.id),
                    "title": r.title,
                    "bwvs_score": r.bwvs_score,
                    "priority_score": r.priority_score,
                    "status": r.status.value if hasattr(r.status, "value") else str(r.status),
                }
                for r in top_risks
            ],
        }
        return Response(
            content=json.dumps(payload, indent=2),
            media_type="application/json",
            headers={"Content-Disposition": 'attachment; filename="contexta-security-report.json"'},
        )

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["section", "metric_or_id", "name_or_title", "value_or_score", "status_or_severity"])
    writer.writerow(["summary", "incidents_total", "Total Incidents", summary["incidents"]["total"], ""])
    writer.writerow(["summary", "incidents_open", "Open Incidents", summary["incidents"]["open"], ""])
    writer.writerow(["summary", "incidents_resolved", "Resolved Incidents", summary["incidents"]["resolved"], ""])
    writer.writerow(["summary", "mttd_seconds", "Mean Time To Detect (s)", summary["incidents"]["mttd_seconds"] if summary["incidents"]["mttd_seconds"] is not None else "N/A", ""])
    writer.writerow(["summary", "mttr_seconds", "Mean Time To Resolve (s)", summary["incidents"]["mttr_seconds"] if summary["incidents"]["mttr_seconds"] is not None else "N/A", ""])
    writer.writerow(["summary", "risks_total", "Total Risks", summary["risks"]["total"], ""])
    writer.writerow(["summary", "risks_average_bwvs", "Average BWVS", summary["risks"]["average_bwvs"], ""])
    writer.writerow(["summary", "assets_total", "Total Assets", summary["assets"]["total"], ""])
    writer.writerow(["summary", "security_logs_total", "Security Logs Total", summary["security_logs"]["total"], ""])
    writer.writerow(["summary", "ledger_blocks_count", "Ledger Blocks", summary["ledger_blocks"]["count"], "valid" if summary["ledger_blocks"]["valid"] else "invalid"])

    for inc in recent_incidents:
        writer.writerow([
            "incident",
            str(inc.id),
            inc.title,
            inc.created_at.isoformat() if inc.created_at else "",
            f"{inc.status.value if hasattr(inc.status, 'value') else inc.status}/{inc.severity.value if hasattr(inc.severity, 'value') else inc.severity}",
        ])
    for r in top_risks:
        writer.writerow([
            "risk",
            str(r.id),
            r.title,
            r.bwvs_score,
            r.status.value if hasattr(r.status, "value") else str(r.status),
        ])

    return Response(
        content=output.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="contexta-security-report.csv"'},
    )

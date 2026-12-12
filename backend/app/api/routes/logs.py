"""
Contexta Backend - Security Log Ingestion & Query Routes

Provides authenticated endpoints for SIEM log ingestion, filtering,
and aggregated telemetry statistics.
"""

from typing import Any, Dict, List, Optional, Union
from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy.ext.asyncio import AsyncSession
import structlog

from app.auth.jwt import TokenData, get_current_active_user
from app.database import get_db
from app.schemas.log import SecurityLogResponse
from app.services.log_service import LogService

logger = structlog.get_logger()
router = APIRouter()


class LogIngestItem(BaseModel):
    """Single SIEM log event payload supporting normalized & generator keys."""

    model_config = ConfigDict(extra="allow")

    timestamp: Optional[str] = None
    created_at: Optional[str] = None
    source: Optional[str] = None
    event_type: Optional[str] = None
    category: Optional[str] = None
    severity: Optional[str] = None
    source_ip: Optional[str] = None
    destination_ip: Optional[str] = None
    source_port: Optional[int] = Field(None, ge=0, le=65535)
    destination_port: Optional[int] = Field(None, ge=0, le=65535)
    user_name: Optional[str] = None
    username: Optional[str] = None
    asset_id: Optional[str] = None
    message: Optional[str] = None
    raw_data: Optional[Any] = None
    raw_log: Optional[Any] = None
    indicators: Optional[Dict[str, Any]] = None

    @model_validator(mode="after")
    def _ensure_non_empty_event(self) -> "LogIngestItem":
        if not any(
            [
                self.message,
                self.event_type,
                self.category,
                self.source,
                self.source_ip,
                self.destination_ip,
            ]
        ):
            raise ValueError("Log event must provide at least message, event_type, category, source, or IP")
        return self


class LogIngestBatch(BaseModel):
    """Batch SIEM log ingestion envelope."""

    logs: List[LogIngestItem] = Field(..., min_length=1, max_length=1000)


class LogIngestResponse(BaseModel):
    """Response returned after ingesting SIEM logs."""

    ingested: int
    ids: List[str]
    correlated_assets: int


class LogListResponse(BaseModel):
    """Paginated security log query response."""

    items: List[SecurityLogResponse]
    total: int
    limit: int
    offset: int


class LogStatsResponse(BaseModel):
    """Aggregated security log counts."""

    total: int
    by_severity: Dict[str, int]
    by_source: Dict[str, int]
    recent_24h: int


@router.post("/ingest", response_model=LogIngestResponse, status_code=status.HTTP_201_CREATED)
async def ingest_logs(
    payload: Union[LogIngestBatch, LogIngestItem] = Body(...),
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """Ingest either a single SIEM log event or a batch `{\"logs\": [...]}` payload."""
    if isinstance(payload, LogIngestBatch):
        entries = [item.model_dump() for item in payload.logs]
    else:
        entries = [payload.model_dump()]

    if not entries:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="No log entries provided",
        )

    service = LogService(db)
    created = await service.ingest_logs(entries)
    correlated_count = sum(1 for row in created if row.asset_id is not None)

    logger.info(
        "SIEM logs ingested",
        count=len(created),
        correlated_assets=correlated_count,
        user_id=current_user.user_id,
    )

    return LogIngestResponse(
        ingested=len(created),
        ids=[str(row.id) for row in created],
        correlated_assets=correlated_count,
    )


@router.get("/stats", response_model=LogStatsResponse)
async def get_log_stats(
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """Get aggregated security log counts from security_logs."""
    service = LogService(db)
    stats = await service.get_log_stats()
    return LogStatsResponse(**stats)


@router.get("", response_model=LogListResponse)
@router.get("/", response_model=LogListResponse, include_in_schema=False)
async def list_logs(
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    severity: Optional[str] = Query(None),
    source: Optional[str] = Query(None),
    asset_id: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """List paginated security logs ordered newest first with optional filters."""
    service = LogService(db)
    rows, total = await service.list_logs(
        limit=limit,
        offset=offset,
        severity=severity,
        source=source,
        asset_id=asset_id,
        search=search,
    )
    return LogListResponse(
        items=[SecurityLogResponse.model_validate(r) for r in rows],
        total=total,
        limit=limit,
        offset=offset,
    )

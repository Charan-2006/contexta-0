"""
Contexta Backend - Ledger Routes

Endpoints for the persistent, DB-backed audit ledger (``ledger_blocks``).
All reads and writes go through ``LedgerService`` on the request's DB session.
"""

from typing import Literal, Optional
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy.ext.asyncio import AsyncSession
import structlog

from app.auth.jwt import get_current_active_user, TokenData, require_role
from app.config import settings
from app.database import get_db
from app.models.user import UserRole
from app.services.ledger_service import LedgerService, block_to_dict

logger = structlog.get_logger()
router = APIRouter()


@router.get("/")
async def get_ledger_info(
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """Get ledger information and statistics."""
    return await LedgerService(db).get_chain_stats()


@router.post("/log")
async def log_event(
    incident_id: str,
    actor: str,
    action: str,
    event_type: str = "action_taken",
    details: Optional[str] = None,
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Log an immutable SOC event into the ledger.

    - **incident_id**: Incident identifier (e.g., INC101)
    - **actor**: Who performed the action (e.g., ResponseAgent, SOC_Analyst)
    - **action**: Description of the action taken
    - **event_type**: Type of event (default: action_taken)
    - **details**: Optional additional details
    """
    data = {"incident_id": incident_id, "action": action, "logged_by": current_user.user_id}
    if details:
        data["details"] = details

    block = await LedgerService(db).append_block(
        action_type=event_type,
        actor=actor,
        resource_type="incident",
        resource_id=incident_id,
        data=data,
    )

    logger.info(
        "SOC event logged to ledger",
        user_id=current_user.user_id,
        incident_id=incident_id,
        actor=actor,
        block_index=block.block_number,
    )
    return block_to_dict(block)


@router.get("/timeline/{incident_id}")
async def get_incident_timeline(
    incident_id: str,
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """Get the complete ledger timeline for a specific incident."""
    blocks = await LedgerService(db).get_incident_blocks(incident_id)
    return {
        "incident_id": incident_id,
        "total_events": len(blocks),
        "timeline": [block_to_dict(b) for b in blocks],
    }


@router.get("/blocks")
async def get_blocks(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    event_type: Optional[str] = None,
    actor: Optional[str] = None,
    order: Literal["asc", "desc"] = Query("asc", description="asc = oldest first, desc = newest first"),
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Get blocks (oldest first by default) with filtering and pagination.

    - **skip**: Number of blocks to skip
    - **limit**: Maximum blocks to return
    - **event_type**: Filter by event type
    - **actor**: Filter by actor
    - **order**: ``asc`` (default) or ``desc`` for newest first
    """
    blocks, total = await LedgerService(db).list_blocks_offset(
        skip=skip, limit=limit, action_type=event_type, actor=actor, ascending=order == "asc"
    )
    return {
        "blocks": [block_to_dict(b) for b in blocks],
        "total": total,
        "skip": skip,
        "limit": limit,
    }


@router.get("/blocks/{block_index}")
async def get_block(
    block_index: int,
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """Get a specific block by index."""
    block = await LedgerService(db).get_block_by_number(block_index)
    if not block:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Block not found")
    return block_to_dict(block)


@router.get("/verify")
async def verify_chain(
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """Verify the cryptographic integrity of the persisted chain."""
    result = await LedgerService(db).verify_chain()
    logger.info("Chain verification requested", user_id=current_user.user_id, valid=result["valid"])
    return result


@router.get("/verify/{block_index}")
async def verify_block(
    block_index: int,
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """Verify a specific block's integrity."""
    return await LedgerService(db).verify_block(block_index)


@router.get("/search")
async def search_blocks(
    query: str,
    field: Optional[str] = Query(None, description="Field to search in (event_type, actor, data)"),
    limit: int = Query(100, ge=1, le=500),
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """Search blocks by content."""
    results = await LedgerService(db).search_blocks(query, field, limit=limit)
    return {
        "query": query,
        "field": field,
        "results": [block_to_dict(b) for b in results],
        "count": len(results),
    }


@router.get("/audit-trail")
async def get_audit_trail(
    incident_id: Optional[str] = None,
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """Export audit trail for compliance, optionally for one incident."""
    trail = await LedgerService(db).export_audit_trail(incident_id=incident_id)
    logger.info(
        "Audit trail exported",
        user_id=current_user.user_id,
        incident_id=incident_id,
        entries=trail["total_entries"],
    )
    return trail


@router.get("/export")
async def export_ledger(
    current_user: TokenData = Depends(require_role([UserRole.ADMIN])),
    db: AsyncSession = Depends(get_db),
):
    """Export the entire ledger (admin only)."""
    service = LedgerService(db)
    logger.info("Full ledger export requested", user_id=current_user.user_id)
    return {
        "exported_at": datetime.utcnow().isoformat(),
        "chain": await service.export_chain(),
        "stats": await service.get_chain_stats(),
    }


@router.post("/reset")
async def reset_ledger(
    current_user: TokenData = Depends(require_role([UserRole.ADMIN])),
    db: AsyncSession = Depends(get_db),
):
    """
    Wipe the ledger and start a new chain (admin only; disabled in production).
    The new chain records who performed the reset.
    """
    if settings.app_env.lower() == "production":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Ledger reset is disabled in production",
        )

    block = await LedgerService(db).reset_ledger(actor=current_user.user_id)
    return {"message": "Ledger reset", "block": block_to_dict(block)}

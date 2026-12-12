"""
Contexta Backend - Playbook Routes

Provides endpoints for playbook management and execution.
"""

from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Body, Depends, HTTPException, status, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
import structlog

from app.database import get_db
from app.models.playbook import Playbook, PlaybookStatus
from app.models.user import UserRole
from app.schemas.playbook import PlaybookCreate, PlaybookResponse, PlaybookExecutionResponse
from app.services.playbook_service import (
    ApprovalForbiddenError,
    ExecutionNotFoundError,
    ExecutionStateError,
    PlaybookExecutionError,
    PlaybookService,
    execution_to_dict,
)
from app.auth.jwt import get_current_active_user, require_role, TokenData

logger = structlog.get_logger()
router = APIRouter()


class PlaybookExecuteBody(BaseModel):
    """Flexible JSON body for executing a playbook with or without an incident ID."""
    model_config = ConfigDict(extra="allow")

    playbook_id: Optional[str] = None
    incident_id: Optional[str] = None
    parameters: Optional[Dict[str, Any]] = None


@router.get("/", response_model=List[PlaybookResponse])
async def list_playbooks(
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=100),
    category: Optional[str] = None,
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db)
):
    """
    List all available playbooks.
    """
    playbook_service = PlaybookService(db)
    
    playbooks, total = await playbook_service.list_playbooks(
        page=page,
        page_size=page_size,
        category=category
    )
    
    return playbooks


class RejectRequest(BaseModel):
    """Body for rejecting a pending destructive step."""
    reason: str = Field(..., min_length=1, max_length=2000)


def _execution_http_error(exc: Exception) -> HTTPException:
    if isinstance(exc, ExecutionNotFoundError):
        return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    if isinstance(exc, ApprovalForbiddenError):
        return HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc))
    if isinstance(exc, ExecutionStateError):
        return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))


# NOTE: declared before "/{playbook_id}" so "executions" isn't parsed as a playbook id.
@router.get("/executions")
async def list_executions(
    status_filter: Optional[PlaybookStatus] = Query(None, alias="status", description="e.g. pending_approval"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=100),
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db)
):
    """List executions (newest first), optionally filtered by status — e.g. the approval queue."""
    executions, total = await PlaybookService(db).list_executions(
        page=page, page_size=page_size, status=status_filter
    )
    playbook_ids = {e.playbook_id for e in executions}
    names = {}
    if playbook_ids:
        rows = (await db.execute(select(Playbook.id, Playbook.name).where(Playbook.id.in_(playbook_ids)))).all()
        names = {pid: name for pid, name in rows}
    items = []
    for e in executions:
        item = execution_to_dict(e)
        item["playbook_name"] = names.get(e.playbook_id)
        items.append(item)
    return {"items": items, "total": total, "page": page, "page_size": page_size,
            "status": status_filter.value if status_filter else None}


@router.get("/{playbook_id}", response_model=PlaybookResponse)
async def get_playbook(
    playbook_id: str,
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Get details of a specific playbook.
    """
    playbook_service = PlaybookService(db)
    
    playbook = await playbook_service.get_playbook(playbook_id)
    
    if not playbook:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Playbook not found"
        )
    
    return playbook


@router.post("/", response_model=PlaybookResponse, status_code=status.HTTP_201_CREATED)
async def create_playbook(
    playbook_data: PlaybookCreate,
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Create a new playbook.
    """
    playbook_service = PlaybookService(db)
    
    data = playbook_data.model_dump()
    data["created_by"] = current_user.user_id
    
    playbook = await playbook_service.create_playbook(data)
    
    logger.info(
        "Playbook created",
        playbook_id=str(playbook.id),
        user_id=current_user.user_id
    )
    
    return playbook


@router.post("/{playbook_id}/execute", response_model=PlaybookExecutionResponse)
async def execute_playbook(
    playbook_id: str,
    incident_id: Optional[str] = Query(None, description="Optional incident ID to run the playbook against"),
    body: Optional[PlaybookExecuteBody] = Body(None),
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Execute a playbook for an incident or as a standalone response action.
    
    - **playbook_id**: ID of the playbook to execute
    - **incident_id**: Optional ID of the incident to run the playbook against
    - **parameters**: Optional parameters for the playbook
    """
    resolved_incident_id = incident_id or (body.incident_id if body else None)
    resolved_params: Dict[str, Any] = {}
    if body:
        if body.parameters:
            resolved_params.update(body.parameters)
        if body.model_extra:
            resolved_params.update(body.model_extra)

    playbook_service = PlaybookService(db)
    
    # Verify playbook exists
    playbook = await playbook_service.get_playbook(playbook_id)
    if not playbook:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Playbook not found"
        )
    
    # Execute playbook
    execution = await playbook_service.execute_playbook(
        playbook_id=playbook_id,
        incident_id=resolved_incident_id,
        parameters=resolved_params,
        executed_by=current_user.user_id
    )
    
    # Ledger: PlaybookService.execute_playbook records "playbook_executed" to ledger_blocks.

    logger.info(
        "Playbook execution started",
        playbook_id=playbook_id,
        incident_id=resolved_incident_id,
        user_id=current_user.user_id
    )
    
    return execution


@router.get("/{playbook_id}/executions")
async def get_playbook_executions(
    playbook_id: str,
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Get execution history for a playbook.
    """
    playbook_service = PlaybookService(db)
    
    executions = await playbook_service.get_playbook_executions(
        playbook_id=playbook_id,
        skip=skip,
        limit=limit
    )

    return [execution_to_dict(e) for e in executions]


@router.get("/executions/{execution_id}")
async def get_execution_status(
    execution_id: str,
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Get status of a specific playbook execution.
    """
    playbook_service = PlaybookService(db)
    
    execution = await playbook_service.get_execution(execution_id)
    
    if not execution:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Execution not found"
        )

    return execution_to_dict(execution)


@router.post("/executions/{execution_id}/approve")
async def approve_execution(
    execution_id: str,
    current_user: TokenData = Depends(require_role([UserRole.ADMIN, UserRole.ANALYST])),
    db: AsyncSession = Depends(get_db)
):
    """
    Approve the destructive step this execution is paused on and resume it.

    403 if the target is a Tier-0/critical asset (or the incident is critical)
    and the caller isn't an admin, or if the caller started the execution
    (four-eyes rule). 409 if the execution isn't pending approval.
    """
    try:
        execution = await PlaybookService(db).approve_execution(
            execution_id, approver_id=current_user.user_id, approver_role=current_user.role
        )
    except (PlaybookExecutionError, ValueError) as exc:
        raise _execution_http_error(exc)
    await db.commit()
    return execution_to_dict(execution)


@router.post("/executions/{execution_id}/reject")
async def reject_execution(
    execution_id: str,
    body: RejectRequest,
    current_user: TokenData = Depends(require_role([UserRole.ADMIN, UserRole.ANALYST])),
    db: AsyncSession = Depends(get_db)
):
    """Reject the pending destructive step; the execution is cancelled and nothing is dispatched."""
    try:
        execution = await PlaybookService(db).reject_execution(
            execution_id, rejected_by=current_user.user_id, reason=body.reason
        )
    except (PlaybookExecutionError, ValueError) as exc:
        raise _execution_http_error(exc)
    await db.commit()
    return execution_to_dict(execution)


@router.post("/executions/{execution_id}/cancel")
async def cancel_execution(
    execution_id: str,
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Cancel a running playbook execution.
    """
    playbook_service = PlaybookService(db)
    
    result = await playbook_service.cancel_execution(
        execution_id,
        cancelled_by=current_user.user_id
    )
    
    if not result:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Execution not found or already completed"
        )
    
    logger.info(
        "Playbook execution cancelled",
        execution_id=execution_id,
        user_id=current_user.user_id
    )
    
    return {"message": "Execution cancelled", "execution_id": execution_id}

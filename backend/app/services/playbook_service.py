"""
Contexta Backend - Playbook Service

This module provides playbook management and execution capabilities.
"""

from typing import List, Optional, Dict, Any
from uuid import UUID
from datetime import datetime
from sqlalchemy import select, func, or_, update
from sqlalchemy.ext.asyncio import AsyncSession
import structlog

from app.config import get_settings
from app.models.asset import Asset, AssetCriticality
from app.models.incident import Incident
from app.models.playbook import Playbook, PlaybookExecution, PlaybookStatus
from app.playbooks.connectors import (
    DESTRUCTIVE_ACTIONS,
    ConnectorError,
    dispatch_action,
    preview_action,
)
from app.services.ledger_service import LedgerService

logger = structlog.get_logger()


class PlaybookExecutionError(Exception):
    """Base class for approval-workflow errors (mapped to HTTP codes by the route)."""


class ExecutionNotFoundError(PlaybookExecutionError):
    """404"""


class ExecutionStateError(PlaybookExecutionError):
    """409 — e.g. approving an execution that is not pending approval."""


class ApprovalForbiddenError(PlaybookExecutionError):
    """403 — approver lacks the required role, or four-eyes rule violated."""


def _status_value(value: Any) -> Optional[str]:
    return getattr(value, "value", value)


def execution_to_dict(execution: PlaybookExecution) -> Dict[str, Any]:
    """JSON-safe view of an execution, including the approval fields."""
    return {
        "id": str(execution.id),
        "playbook_id": str(execution.playbook_id),
        "playbook_name": execution.playbook.name if "playbook" in execution.__dict__ and execution.playbook else None,
        "incident_id": str(execution.incident_id) if execution.incident_id else None,
        "status": _status_value(execution.status),
        "executed_by": str(execution.executed_by) if execution.executed_by else None,
        "started_at": execution.started_at.isoformat() if execution.started_at else None,
        "completed_at": execution.completed_at.isoformat() if execution.completed_at else None,
        "step_results": execution.step_results or [],
        "error_message": execution.error_message,
        "output": execution.output or {},
        "requires_approval": bool(execution.requires_approval),
        "approved_by": execution.approved_by,
        "approved_at": execution.approved_at.isoformat() if execution.approved_at else None,
        "rejection_reason": execution.rejection_reason,
        "pending_step_index": execution.pending_step_index,
        "dry_run_preview": execution.dry_run_preview,
        "created_at": execution.created_at.isoformat() if execution.created_at else None,
    }


def to_uuid(val: Any) -> Optional[UUID]:
    """Safely convert value to UUID or return None."""
    if val is None:
        return None
    if isinstance(val, UUID):
        return val
    try:
        return UUID(str(val))
    except (ValueError, TypeError, AttributeError):
        return None


class PlaybookService:
    """
    Service for managing and executing playbooks.
    
    Provides methods for:
    - Playbook CRUD operations
    - Playbook execution
    - Execution history tracking
    """
    
    def __init__(self, db: AsyncSession):
        """Initialize service with database session."""
        self.db = db
    
    async def create_playbook(self, playbook_data: Dict[str, Any]) -> Playbook:
        """
        Create a new playbook.
        
        Args:
            playbook_data: Playbook configuration
            
        Returns:
            Created Playbook model
        """
        clean_data = {k: v for k, v in playbook_data.items() if hasattr(Playbook, k)}
        playbook = Playbook(**clean_data)
        self.db.add(playbook)
        await self.db.flush()
        logger.info("Created playbook", name=playbook.name)
        return playbook
    
    async def get_by_id(self, id: Any) -> Optional[Playbook]:
        """Get playbook by ID."""
        uid = to_uuid(id)
        if not uid:
            return None
        result = await self.db.execute(
            select(Playbook).where(Playbook.id == uid)
        )
        return result.scalar_one_or_none()
    
    async def get_playbook(self, playbook_id: Any) -> Optional[Playbook]:
        """Get playbook by ID string or UUID."""
        return await self.get_by_id(playbook_id)
    
    async def get_by_name(self, name: str) -> Optional[Playbook]:
        """Get playbook by name."""
        result = await self.db.execute(
            select(Playbook).where(Playbook.name == name)
        )
        return result.scalar_one_or_none()
    
    async def update_playbook(
        self,
        playbook: Playbook,
        update_data: Dict[str, Any]
    ) -> Playbook:
        """Update an existing playbook."""
        for key, value in update_data.items():
            if hasattr(playbook, key) and value is not None:
                setattr(playbook, key, value)
        playbook.updated_at = datetime.utcnow()
        await self.db.flush()
        return playbook
    
    async def list_playbooks(
        self,
        page: int = 1,
        page_size: int = 20,
        category: str = None,
        is_active: bool = True
    ) -> tuple[List[Playbook], int]:
        """List playbooks with pagination."""
        query = select(Playbook).where(Playbook.is_active == is_active)
        count_query = select(func.count(Playbook.id)).where(Playbook.is_active == is_active)
        
        if category:
            query = query.where(Playbook.category == category)
            count_query = count_query.where(Playbook.category == category)
        
        total_result = await self.db.execute(count_query)
        total = total_result.scalar()
        
        offset = (page - 1) * page_size
        query = query.order_by(Playbook.name).offset(offset).limit(page_size)
        
        result = await self.db.execute(query)
        playbooks = result.scalars().all()
        
        return list(playbooks), total
    
    async def execute_playbook(
        self,
        playbook_id: Any,
        incident_id: Any = None,
        executed_by: Any = None,
        parameters: Dict[str, Any] = None
    ) -> PlaybookExecution:
        """
        Start a playbook execution.

        Non-destructive steps run immediately. The first destructive step
        (``DESTRUCTIVE_ACTIONS``) pauses the execution in ``PENDING_APPROVAL``
        with an exact ``dry_run_preview``; it runs only after
        :meth:`approve_execution`. A destructive step whose target is invalid or
        missing fails the execution instead of being offered for approval.
        """
        playbook_uid = to_uuid(playbook_id)
        incident_uid = to_uuid(incident_id)
        executed_uid = to_uuid(executed_by)

        playbook = await self.get_by_id(playbook_uid)
        if not playbook:
            raise ValueError(f"Playbook {playbook_id} not found")

        if not playbook.is_active:
            raise ValueError(f"Playbook {playbook.name} is not active")

        execution = PlaybookExecution(
            playbook_id=playbook_uid,
            incident_id=incident_uid,
            executed_by=executed_uid,
            status=PlaybookStatus.PENDING,
            step_results=[],
            requires_approval=False,
            output={
                "parameters": dict(parameters or {}),
                "requested_by": str(executed_by) if executed_by else None,
                "approvals": [],
            },
        )
        self.db.add(execution)
        await self.db.flush()
        execution.start()

        await LedgerService(self.db).append_block(
            action_type="playbook_executed",
            actor=str(executed_by) if executed_by else "system",
            resource_type="playbook",
            resource_id=str(playbook_id),
            data={
                "playbook_name": playbook.name,
                "incident_id": str(incident_id) if incident_id else None,
                "execution_id": str(execution.id),
            },
        )

        context = await self._load_context(execution)
        await self._run_steps(execution, playbook, context, start_index=0)
        await self.db.flush()
        return execution

    # ── human-in-the-loop ───────────────────────────────────────────────────

    async def approve_execution(
        self,
        execution_id: Any,
        approver_id: Any,
        approver_role: str,
    ) -> PlaybookExecution:
        """
        Approve the destructive step an execution is paused on, then resume.

        Raises:
            ExecutionNotFoundError: unknown id
            ExecutionStateError: not in PENDING_APPROVAL (incl. lost a race)
            ApprovalForbiddenError: critical/Tier-0 target needs an admin, or the
                approver started this execution (four-eyes rule)
        """
        execution = await self.get_execution(execution_id)
        if not execution:
            raise ExecutionNotFoundError("Execution not found")
        if execution.status != PlaybookStatus.PENDING_APPROVAL or execution.pending_step_index is None:
            raise ExecutionStateError(f"Execution is {_status_value(execution.status)}, not pending_approval")

        role = str(getattr(approver_role, "value", approver_role) or "").lower()
        preview = dict(execution.dry_run_preview or {})
        context = await self._load_context(execution)
        policy = self._approval_policy(preview.get("action"), context, preview.get("target_asset"))
        if policy["required_role"] == "admin" and role != "admin":
            raise ApprovalForbiddenError(f"Admin approval required: {policy['reason']}")
        if (
            get_settings().playbook_require_distinct_approver
            and execution.executed_by is not None
            and str(execution.executed_by) == str(approver_id)
        ):
            raise ApprovalForbiddenError("Four-eyes rule: the user who started this execution cannot approve it")

        step_index = execution.pending_step_index
        approved_at = datetime.utcnow()
        if not await self._claim(execution, PlaybookStatus.PENDING_APPROVAL, PlaybookStatus.RUNNING, step_index):
            raise ExecutionStateError("Execution was approved, rejected or cancelled by someone else")

        execution.approved_by = str(approver_id)
        execution.approved_at = approved_at
        output = dict(execution.output or {})
        output["approvals"] = list(output.get("approvals") or []) + [{
            "step_index": step_index,
            "action": preview.get("action"),
            "target": preview.get("target"),
            "approved_by": str(approver_id),
            "approver_role": role,
            "approved_at": approved_at.isoformat(),
        }]
        execution.output = output
        self._replace_step_result(execution, step_index, status="approved", output={"approved_by": str(approver_id)})

        await LedgerService(self.db).append_block(
            action_type="playbook_approved",
            actor=str(approver_id),
            resource_type="playbook_execution",
            resource_id=str(execution.id),
            data={
                "execution_id": str(execution.id),
                "incident_id": str(execution.incident_id) if execution.incident_id else None,
                "step_index": step_index,
                "action": preview.get("action"),
                "target": preview.get("target"),
                "approver_role": role,
                "required_role": policy["required_role"],
            },
        )
        logger.info("Playbook step approved", execution_id=str(execution.id), step_index=step_index,
                    action=preview.get("action"), approver=str(approver_id))

        playbook = await self.get_by_id(execution.playbook_id)
        await self._run_steps(execution, playbook, context, start_index=step_index,
                              approved={step_index: preview})
        await self.db.flush()
        return execution

    async def reject_execution(self, execution_id: Any, rejected_by: Any, reason: str) -> PlaybookExecution:
        """Reject the pending destructive step; the execution is cancelled (nothing dispatched)."""
        reason = " ".join(str(reason or "").split())
        if not reason:
            raise ValueError("A rejection reason is required")
        execution = await self.get_execution(execution_id)
        if not execution:
            raise ExecutionNotFoundError("Execution not found")
        if execution.status != PlaybookStatus.PENDING_APPROVAL:
            raise ExecutionStateError(f"Execution is {_status_value(execution.status)}, not pending_approval")

        step_index = execution.pending_step_index
        preview = dict(execution.dry_run_preview or {})
        if not await self._claim(execution, PlaybookStatus.PENDING_APPROVAL, PlaybookStatus.CANCELLED, step_index):
            raise ExecutionStateError("Execution was approved, rejected or cancelled by someone else")

        execution.rejection_reason = reason[:2000]
        execution.completed_at = datetime.utcnow()
        execution.error_message = f"Rejected by {rejected_by}: {reason[:500]}"
        execution.pending_step_index = None
        self._replace_step_result(execution, step_index, status="rejected",
                                  error=f"Rejected by {rejected_by}: {reason[:300]}")

        await LedgerService(self.db).append_block(
            action_type="playbook_rejected",
            actor=str(rejected_by),
            resource_type="playbook_execution",
            resource_id=str(execution.id),
            data={
                "execution_id": str(execution.id),
                "incident_id": str(execution.incident_id) if execution.incident_id else None,
                "step_index": step_index,
                "action": preview.get("action"),
                "target": preview.get("target"),
                "reason": reason[:500],
            },
        )
        logger.info("Playbook step rejected", execution_id=str(execution.id), step_index=step_index)
        await self.db.flush()
        return execution

    async def _claim(self, execution: PlaybookExecution, expected: PlaybookStatus,
                     new_status: PlaybookStatus, step_index: Optional[int]) -> bool:
        """Atomically move expected -> new_status; False if another request got there first."""
        result = await self.db.execute(
            update(PlaybookExecution)
            .where(
                PlaybookExecution.id == execution.id,
                PlaybookExecution.status == expected,
                PlaybookExecution.pending_step_index == step_index,
            )
            .values(status=new_status)
            .execution_options(synchronize_session=False)
        )
        if result.rowcount != 1:
            return False
        execution.status = new_status
        return True

    # ── step runner ─────────────────────────────────────────────────────────

    async def _run_steps(
        self,
        execution: PlaybookExecution,
        playbook: Playbook,
        context: Dict[str, Any],
        start_index: int,
        approved: Optional[Dict[int, Dict[str, Any]]] = None,
    ) -> None:
        """Run steps from ``start_index`` until done, failed, or paused for approval."""
        approved = approved or {}
        steps = list(playbook.steps or [])
        params = dict((execution.output or {}).get("parameters") or {})

        for index in range(start_index, len(steps)):
            step = steps[index] if isinstance(steps[index], dict) else {}
            action = str(step.get("action") or "").strip()
            merged = {**(step.get("parameters") or {}), **params}
            started = datetime.utcnow()

            if action in DESTRUCTIVE_ACTIONS and index not in approved:
                try:
                    preview = self._build_preview(index, step, action, merged, context)
                except ValueError as e:
                    self._append_step_result(execution, index, step, "failed", started, error=str(e))
                    await self._record_step_failure(execution, index, action, str(e))
                    if step.get("on_failure", "stop") == "stop":
                        execution.fail(f"Step {index + 1} ({action}) invalid: {e}")
                        await self._record_finished(execution, playbook)
                        return
                    continue
                execution.await_approval(index, preview)
                self._append_step_result(execution, index, step, "awaiting_approval", started,
                                         output={"dry_run_preview": preview})
                await LedgerService(self.db).append_block(
                    action_type="playbook_approval_requested",
                    actor=(execution.output or {}).get("requested_by") or "system",
                    resource_type="playbook_execution",
                    resource_id=str(execution.id),
                    data={
                        "execution_id": str(execution.id),
                        "incident_id": str(execution.incident_id) if execution.incident_id else None,
                        "step_index": index,
                        "action": action,
                        "target": preview["target"],
                        "required_role": preview["approval_policy"]["required_role"],
                        "mode": preview["mode"],
                    },
                )
                logger.info("Playbook paused for approval", execution_id=str(execution.id),
                            step_index=index, action=action, target=preview["target"])
                return

            # What runs is exactly what was approved.
            target = approved[index]["target"] if index in approved else self._resolve_target(action, merged, context)[0]
            dispatch_context = {
                "execution_id": str(execution.id),
                "incident_id": str(execution.incident_id) if execution.incident_id else None,
                "playbook_name": playbook.name,
                "step_name": step.get("name"),
                "requested_by": (execution.output or {}).get("requested_by"),
                "approved_by": execution.approved_by if index in approved else None,
                "asset_id": ((approved.get(index) or {}).get("target_asset") or {}).get("id"),
                "severity": context.get("severity"),
                "message": merged.get("message") or merged.get("template"),
                "channels": merged.get("channels"),
                "recipients": merged.get("recipients"),
                "idempotency_key": f"{execution.id}:{index}",
            }
            try:
                outcome = await dispatch_action(action, target, dispatch_context)
                status = "completed" if outcome.get("dispatched") else "dry_run"
                self._append_step_result(execution, index, step, status, started, output=outcome)
                if action in DESTRUCTIVE_ACTIONS:
                    await LedgerService(self.db).append_block(
                        action_type="playbook_action_executed",
                        actor=execution.approved_by or "system",
                        resource_type="playbook_execution",
                        resource_id=str(execution.id),
                        data={
                            "execution_id": str(execution.id),
                            "step_index": index,
                            "action": action,
                            "target": outcome.get("target"),
                            "mode": outcome.get("mode"),
                            "dispatched": outcome.get("dispatched"),
                            "status_code": outcome.get("status_code"),
                        },
                    )
            except (ConnectorError, ValueError) as e:
                self._append_step_result(execution, index, step, "failed", started, error=str(e))
                await self._record_step_failure(execution, index, action, str(e))
                if step.get("on_failure", "stop") == "stop":
                    execution.fail(f"Step {index + 1} ({action}) failed: {e}")
                    await self._record_finished(execution, playbook)
                    return

        results = execution.step_results or []
        output = dict(execution.output or {})
        output["summary"] = {
            "total_steps": len(steps),
            "steps_completed": sum(1 for r in results if r.get("status") == "completed"),
            "steps_dry_run": sum(1 for r in results if r.get("status") == "dry_run"),
            "steps_failed": sum(1 for r in results if r.get("status") == "failed"),
        }
        execution.pending_step_index = None
        execution.complete(output)
        await self._record_finished(execution, playbook)

    def _build_preview(self, index: int, step: Dict[str, Any], action: str,
                       params: Dict[str, Any], context: Dict[str, Any]) -> Dict[str, Any]:
        """Exact, validated description of what the destructive step will do. Raises ValueError."""
        raw_target, asset = self._resolve_target(action, params, context)
        if raw_target in (None, ""):
            raise ValueError(f"{action} has no target: set it in the step/execution parameters or on the incident")
        preview = preview_action(action, raw_target)
        preview.update({
            "step_index": index,
            "step_name": step.get("name"),
            "target_asset": asset,
            "approval_policy": self._approval_policy(action, context, asset),
            "incident_id": context.get("incident_id"),
            "created_at": datetime.utcnow().isoformat(),
        })
        return preview

    @staticmethod
    def _resolve_target(action: str, params: Dict[str, Any], context: Dict[str, Any]):
        """(target, asset) for an action from explicit params, falling back to incident data."""
        def first(*keys):
            for key in keys:
                value = params.get(key)
                if isinstance(value, (list, tuple)):
                    value = value[0] if value else None
                if value not in (None, ""):
                    return value
            return None

        def known_asset(value):
            """Inventory asset matching an explicit target, on the incident or not."""
            wanted = str(value).strip().lower()
            for a in list(context.get("assets") or []) + list(context.get("target_assets") or []):
                if wanted in {str(a.get(k) or "").lower() for k in ("id", "hostname", "ip_address")}:
                    return a
            return None

        iocs = context.get("iocs") or {}
        if action == "block_ip":
            ip = first("ip", "target_ip", "ips", "target") or next(iter(iocs.get("ips") or []), None)
            return ip, known_asset(ip) if ip else None
        if action == "isolate_host":
            explicit = first("host", "hostname", "asset_id", "target")
            assets = context.get("assets") or []
            if explicit is not None:
                return explicit, known_asset(explicit)
            asset = assets[0] if assets else None
            return (asset.get("hostname") or asset.get("ip_address") or asset["id"]) if asset else None, asset
        if action in ("disable_user", "revoke_sessions"):
            return first("user", "username", "account", "target") or next(iter(iocs.get("usernames") or []), None), None
        if action == "quarantine_file":
            return first("file_hash", "hash", "path", "target") or next(iter(iocs.get("hashes") or []), None), None
        if action == "notify":
            return first("channels", "target"), None
        return first("target"), None

    @staticmethod
    def _approval_policy(action: Optional[str], context: Dict[str, Any], asset: Optional[Dict[str, Any]]) -> Dict[str, str]:
        """Admins must approve containment touching Tier-0 assets or critical incidents."""
        tier0 = [a for a in ([asset] if asset else []) + list(context.get("assets") or []) if a and a.get("tier0")]
        if tier0:
            return {"required_role": "admin",
                    "reason": f"Tier-0/critical asset {tier0[0].get('name') or tier0[0]['id']} is affected"}
        if context.get("severity") == "critical":
            return {"required_role": "admin", "reason": "Incident severity is critical"}
        return {"required_role": "analyst", "reason": "Standard destructive action"}

    async def _load_context(self, execution: PlaybookExecution) -> Dict[str, Any]:
        """
        Incident IOCs/severity and affected assets (with Tier-0 flag) for target resolution.

        ``target_assets`` holds inventory assets named explicitly in the request, so
        Tier-0 hosts need an admin even when they are not linked to the incident.
        """
        context: Dict[str, Any] = {"incident_id": str(execution.incident_id) if execution.incident_id else None,
                                   "iocs": {}, "assets": [], "target_assets": [], "severity": None}
        context["target_assets"] = await self._assets_named_in((execution.output or {}).get("parameters") or {})
        if not execution.incident_id:
            return context
        incident = await self.db.get(Incident, execution.incident_id)
        if not incident:
            return context
        context["iocs"] = incident.iocs or {}
        context["severity"] = _status_value(incident.severity)
        asset_ids = [to_uuid(a) for a in incident.affected_assets or []]
        asset_ids = [a for a in asset_ids if a]
        if asset_ids:
            rows = (await self.db.execute(select(Asset).where(Asset.id.in_(asset_ids)))).scalars().all()
            by_id = {r.id: r for r in rows}
            for aid in asset_ids:
                a = by_id.get(aid)
                if a is not None:
                    context["assets"].append(self._asset_info(a))
        return context

    @staticmethod
    def _asset_info(a: Asset) -> Dict[str, Any]:
        twin_crit = ((a.asset_metadata or {}).get("twin") or {}).get("criticality") if isinstance(a.asset_metadata, dict) else None
        return {
            "id": str(a.id),
            "name": a.name,
            "hostname": a.hostname,
            "ip_address": a.ip_address,
            "criticality": _status_value(a.criticality),
            "tier0": a.criticality == AssetCriticality.PAYMENT_PAYROLL or twin_crit == "critical",
        }

    async def _assets_named_in(self, params: Dict[str, Any]) -> List[Dict[str, Any]]:
        """Assets whose id, hostname or IP is given as an explicit target parameter."""
        names = set()
        for key in ("host", "hostname", "asset_id", "target", "ip", "target_ip", "ips"):
            value = params.get(key)
            for item in value if isinstance(value, (list, tuple)) else [value]:
                if item not in (None, ""):
                    names.add(str(item).strip().lower())
        if not names:
            return []
        ids = [u for u in (to_uuid(n) for n in names) if u]
        rows = (await self.db.execute(
            select(Asset).where(or_(
                func.lower(Asset.hostname).in_(names),
                func.lower(Asset.ip_address).in_(names),
                Asset.id.in_(ids),
            ))
        )).scalars().all()
        return [self._asset_info(a) for a in rows]

    # ── step-result / ledger helpers ────────────────────────────────────────

    @staticmethod
    def _append_step_result(execution, index, step, status, started, output=None, error=None) -> None:
        results = [r for r in (execution.step_results or []) if r.get("step_index") != index]
        results.append({
            "step_index": index,
            "step_order": step.get("order", index + 1),
            "step_name": step.get("name", f"Step {index + 1}"),
            "action": step.get("action"),
            "status": status,
            "output": output,
            "error": error,
            "duration_seconds": round((datetime.utcnow() - started).total_seconds(), 6),
        })
        execution.step_results = sorted(results, key=lambda r: r["step_index"])  # reassign: JSON column

    @staticmethod
    def _replace_step_result(execution, index, status, output=None, error=None) -> None:
        results = []
        for r in execution.step_results or []:
            if r.get("step_index") == index:
                r = {**r, "status": status, "error": error or r.get("error"),
                     "output": {**(r.get("output") or {}), **(output or {})}}
            results.append(r)
        execution.step_results = results

    async def _record_step_failure(self, execution, index, action, error) -> None:
        await LedgerService(self.db).append_block(
            action_type="playbook_step_failed",
            actor="system",
            resource_type="playbook_execution",
            resource_id=str(execution.id),
            data={"execution_id": str(execution.id), "step_index": index, "action": action, "error": error[:300]},
        )

    async def _record_finished(self, execution, playbook) -> None:
        await LedgerService(self.db).append_block(
            action_type="playbook_completed" if execution.status == PlaybookStatus.COMPLETED else "playbook_failed",
            actor="system",
            resource_type="playbook_execution",
            resource_id=str(execution.id),
            data={"execution_id": str(execution.id), "playbook_name": playbook.name if playbook else None,
                  "status": _status_value(execution.status), "error": execution.error_message},
        )

    async def get_execution(self, execution_id: Any) -> Optional[PlaybookExecution]:
        """Get playbook execution by ID."""
        uid = to_uuid(execution_id)
        if not uid:
            return None
        result = await self.db.execute(
            select(PlaybookExecution).where(PlaybookExecution.id == uid)
        )
        return result.scalar_one_or_none()

    async def cancel_execution(
        self,
        execution_id: Any,
        cancelled_by: Any = None
    ) -> Optional[PlaybookExecution]:
        """
        Cancel a pending or running playbook execution.

        Args:
            execution_id: Execution ID string or UUID
            cancelled_by: ID of the user cancelling (audit logging)

        Returns:
            The cancelled PlaybookExecution, or None if it does not exist
            or has already reached a terminal state (completed/failed/cancelled).
        """
        execution = await self.get_execution(execution_id)
        if not execution:
            return None

        if execution.status not in (PlaybookStatus.PENDING, PlaybookStatus.RUNNING, PlaybookStatus.PENDING_APPROVAL):
            return None

        execution.status = PlaybookStatus.CANCELLED
        execution.pending_step_index = None
        execution.completed_at = datetime.utcnow()
        execution.error_message = (
            f"Cancelled by {cancelled_by}" if cancelled_by else "Cancelled"
        )
        await self.db.flush()

        await LedgerService(self.db).append_block(
            action_type="playbook_cancelled",
            actor=str(cancelled_by) if cancelled_by else "system",
            resource_type="playbook_execution",
            resource_id=str(execution.id),
            data={
                "execution_id": str(execution.id),
                "playbook_id": str(execution.playbook_id),
                "incident_id": str(execution.incident_id) if execution.incident_id else None,
            },
        )

        logger.info(
            "Playbook execution cancelled",
            execution_id=str(execution.id),
            cancelled_by=str(cancelled_by) if cancelled_by else None
        )
        return execution

    async def get_playbook_executions(
        self,
        playbook_id: Any,
        skip: int = 0,
        limit: int = 20
    ) -> List[PlaybookExecution]:
        """Get execution history for a playbook."""
        uid = to_uuid(playbook_id)
        if not uid:
            return []
        page = (skip // limit) + 1 if limit > 0 else 1
        executions, _ = await self.list_executions(playbook_id=uid, page=page, page_size=limit)
        return executions
    
    async def list_executions(
        self,
        playbook_id: UUID = None,
        incident_id: UUID = None,
        page: int = 1,
        page_size: int = 20,
        status: Optional[PlaybookStatus] = None,
    ) -> tuple[List[PlaybookExecution], int]:
        """List playbook executions (newest first) with optional filters."""
        query = select(PlaybookExecution)
        count_query = select(func.count(PlaybookExecution.id))

        if status is not None:
            query = query.where(PlaybookExecution.status == status)
            count_query = count_query.where(PlaybookExecution.status == status)

        if playbook_id:
            query = query.where(PlaybookExecution.playbook_id == playbook_id)
            count_query = count_query.where(PlaybookExecution.playbook_id == playbook_id)
        
        if incident_id:
            query = query.where(PlaybookExecution.incident_id == incident_id)
            count_query = count_query.where(PlaybookExecution.incident_id == incident_id)
        
        total_result = await self.db.execute(count_query)
        total = total_result.scalar()
        
        offset = (page - 1) * page_size
        query = query.order_by(PlaybookExecution.created_at.desc()).offset(offset).limit(page_size)
        
        result = await self.db.execute(query)
        executions = result.scalars().all()
        
        return list(executions), total
    
    async def create_default_playbooks(self) -> List[Playbook]:
        """
        Create default playbooks for common scenarios.
        
        Returns:
            List of created playbooks
        """
        default_playbooks = [
            {
                "name": "Malware Containment",
                "description": "Isolate infected host and collect forensic evidence",
                "category": "incident_response",
                "steps": [
                    {
                        "order": 1,
                        "name": "Isolate Host",
                        "action": "isolate_host",
                        "parameters": {},
                        "on_failure": "stop",
                        "timeout_seconds": 60
                    },
                    {
                        "order": 2,
                        "name": "Collect Forensics",
                        "action": "collect_forensics",
                        "parameters": {"include_memory": True},
                        "on_failure": "continue",
                        "timeout_seconds": 300
                    },
                    {
                        "order": 3,
                        "name": "Notify Security Team",
                        "action": "notify",
                        "parameters": {
                            "channels": ["email", "slack"],
                            "template": "malware_alert"
                        },
                        "on_failure": "continue",
                        "timeout_seconds": 30
                    }
                ],
                "is_active": True,
                "is_automated": False,
                "estimated_duration": 10
            },
            {
                "name": "Compromised Account Response",
                "description": "Disable compromised user account and reset credentials",
                "category": "incident_response",
                "steps": [
                    {
                        "order": 1,
                        "name": "Disable User Account",
                        "action": "disable_user",
                        "parameters": {},
                        "on_failure": "stop",
                        "timeout_seconds": 30
                    },
                    {
                        "order": 2,
                        "name": "Revoke Active Sessions",
                        "action": "revoke_sessions",
                        "parameters": {},
                        "on_failure": "continue",
                        "timeout_seconds": 30
                    },
                    {
                        "order": 3,
                        "name": "Notify User Manager",
                        "action": "notify",
                        "parameters": {
                            "channels": ["email"],
                            "template": "account_compromised"
                        },
                        "on_failure": "continue",
                        "timeout_seconds": 30
                    }
                ],
                "is_active": True,
                "is_automated": False,
                "estimated_duration": 5
            },
            {
                "name": "Critical Vulnerability Remediation",
                "description": "Patch critical vulnerability and verify remediation",
                "category": "remediation",
                "steps": [
                    {
                        "order": 1,
                        "name": "Create Change Request",
                        "action": "create_change_request",
                        "parameters": {"priority": "critical"},
                        "on_failure": "stop",
                        "timeout_seconds": 60
                    },
                    {
                        "order": 2,
                        "name": "Apply Patch",
                        "action": "apply_patch",
                        "parameters": {},
                        "on_failure": "stop",
                        "timeout_seconds": 600
                    },
                    {
                        "order": 3,
                        "name": "Verify Remediation",
                        "action": "scan_vulnerability",
                        "parameters": {},
                        "on_failure": "continue",
                        "timeout_seconds": 300
                    },
                    {
                        "order": 4,
                        "name": "Update Risk Status",
                        "action": "update_risk",
                        "parameters": {"status": "mitigated"},
                        "on_failure": "continue",
                        "timeout_seconds": 30
                    }
                ],
                "is_active": True,
                "is_automated": False,
                "estimated_duration": 20
            },
            {
                "name": "Block Malicious IP",
                "description": "Block malicious IP address at firewall",
                "category": "containment",
                "steps": [
                    {
                        "order": 1,
                        "name": "Block IP at Firewall",
                        "action": "block_ip",
                        "parameters": {},
                        "on_failure": "stop",
                        "timeout_seconds": 30
                    },
                    {
                        "order": 2,
                        "name": "Add to Threat Intel",
                        "action": "add_to_blocklist",
                        "parameters": {"list": "malicious_ips"},
                        "on_failure": "continue",
                        "timeout_seconds": 30
                    },
                    {
                        "order": 3,
                        "name": "Log Action",
                        "action": "notify",
                        "parameters": {
                            "channels": ["log"],
                            "template": "ip_blocked"
                        },
                        "on_failure": "continue",
                        "timeout_seconds": 10
                    }
                ],
                "is_active": True,
                "is_automated": True,
                "estimated_duration": 2
            }
        ]
        
        created_playbooks = []
        for pb_data in default_playbooks:
            existing = await self.get_by_name(pb_data["name"])
            if not existing:
                playbook = await self.create_playbook(pb_data)
                created_playbooks.append(playbook)
            else:
                created_playbooks.append(existing)
        
        logger.info("Created default playbooks", count=len(created_playbooks))
        return created_playbooks

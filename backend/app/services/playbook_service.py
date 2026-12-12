"""
Contexta Backend - Playbook Service

This module provides playbook management and execution capabilities.
"""

from typing import List, Optional, Dict, Any
from uuid import UUID
from datetime import datetime
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
import structlog
import asyncio

from app.models.playbook import Playbook, PlaybookExecution, PlaybookStatus
from app.services.ledger_service import LedgerService

logger = structlog.get_logger()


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
        Execute a playbook.
        
        Args:
            playbook_id: Playbook to execute
            incident_id: Related incident
            executed_by: User executing
            parameters: Execution parameters
            
        Returns:
            PlaybookExecution record
        """
        playbook_uid = to_uuid(playbook_id)
        incident_uid = to_uuid(incident_id)
        executed_uid = to_uuid(executed_by)

        playbook = await self.get_by_id(playbook_uid)
        if not playbook:
            raise ValueError(f"Playbook {playbook_id} not found")
        
        if not playbook.is_active:
            raise ValueError(f"Playbook {playbook.name} is not active")
        
        # Create execution record
        execution = PlaybookExecution(
            playbook_id=playbook_uid,
            incident_id=incident_uid,
            executed_by=executed_uid,
            status=PlaybookStatus.PENDING,
            step_results=[]
        )
        self.db.add(execution)
        await self.db.flush()
        
        # Start execution
        execution.start()
        
        # Log to ledger
        ledger_service = LedgerService(self.db)
        await ledger_service.record_action(
            action_type="playbook_executed",
            actor=str(executed_by) if executed_by else "system",
            resource_type="playbook",
            resource_id=str(playbook_id),
            data={
                "playbook_name": playbook.name,
                "incident_id": str(incident_id) if incident_id else None,
                "execution_id": str(execution.id)
            }
        )
        
        # Execute steps
        step_results = []
        try:
            for step in playbook.steps:
                step_start = datetime.utcnow()
                step_result = await self._execute_step(step, parameters or {})
                step_duration = (datetime.utcnow() - step_start).total_seconds()
                
                step_results.append({
                    "step_order": step.get("order", 0),
                    "step_name": step.get("name", "Unknown"),
                    "status": step_result.get("status", "completed"),
                    "output": step_result.get("output"),
                    "error": step_result.get("error"),
                    "duration_seconds": step_duration
                })
                
                # Check if we should stop on failure
                if step_result.get("status") == "failed":
                    if step.get("on_failure", "stop") == "stop":
                        break
            
            execution.step_results = step_results
            execution.complete({
                "steps_completed": len(step_results),
                "total_steps": len(playbook.steps)
            })
            
        except Exception as e:
            logger.error("Playbook execution failed", error=str(e))
            execution.step_results = step_results
            execution.fail(str(e))
        
        await self.db.flush()
        return execution
    
    async def _execute_step(
        self,
        step: Dict[str, Any],
        parameters: Dict[str, Any]
    ) -> Dict[str, Any]:
        """
        Execute a single playbook step.
        
        This is a simulation - in production, this would integrate with
        actual security tools and systems.
        
        Args:
            step: Step configuration
            parameters: Execution parameters
            
        Returns:
            Step execution result
        """
        action = step.get("action", "")
        step_params = step.get("parameters", {})
        
        # Merge with execution parameters
        merged_params = {**step_params, **parameters}
        
        logger.info("Executing step", step=step.get("name"), action=action)
        
        # Simulate step execution based on action type
        # In production, these would integrate with real systems
        
        if action == "isolate_host":
            # Simulate host isolation
            await asyncio.sleep(0.5)
            return {
                "status": "completed",
                "output": {
                    "isolated": True,
                    "host": merged_params.get("host", "unknown"),
                    "method": "network_acl"
                }
            }
        
        elif action == "block_ip":
            await asyncio.sleep(0.3)
            return {
                "status": "completed",
                "output": {
                    "blocked": True,
                    "ip": merged_params.get("ip", "unknown"),
                    "firewall_rule_id": "FW-12345"
                }
            }
        
        elif action == "disable_user":
            await asyncio.sleep(0.2)
            return {
                "status": "completed",
                "output": {
                    "disabled": True,
                    "user": merged_params.get("user", "unknown")
                }
            }
        
        elif action == "collect_forensics":
            await asyncio.sleep(1.0)
            return {
                "status": "completed",
                "output": {
                    "collected": True,
                    "artifacts": ["memory_dump", "disk_image", "logs"],
                    "storage_location": "/forensics/case_001/"
                }
            }
        
        elif action == "notify":
            await asyncio.sleep(0.1)
            return {
                "status": "completed",
                "output": {
                    "notified": True,
                    "channels": merged_params.get("channels", ["email"]),
                    "recipients": merged_params.get("recipients", [])
                }
            }
        
        elif action == "scan_vulnerability":
            await asyncio.sleep(2.0)
            return {
                "status": "completed",
                "output": {
                    "scanned": True,
                    "vulnerabilities_found": 0,
                    "scan_id": "SCAN-67890"
                }
            }
        
        else:
            # Generic action simulation
            await asyncio.sleep(0.5)
            return {
                "status": "completed",
                "output": {
                    "action": action,
                    "result": "simulated",
                    "parameters": merged_params
                }
            }
    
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

        if execution.status not in (PlaybookStatus.PENDING, PlaybookStatus.RUNNING):
            return None

        execution.status = PlaybookStatus.CANCELLED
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
        page_size: int = 20
    ) -> tuple[List[PlaybookExecution], int]:
        """List playbook executions with filters."""
        query = select(PlaybookExecution)
        count_query = select(func.count(PlaybookExecution.id))
        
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

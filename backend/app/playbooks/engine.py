"""
Contexta Backend - Playbook Planning Engine (registry playbooks)

Walks a file-based response playbook (``backend/playbooks/*.json``) against an
incident. Non-destructive actions (notify_team, log_action) are recorded;
destructive containment (block_ip, isolate_host, ...) is **never executed
here** — it is validated and returned as ``approval_required`` with a preview.
Real containment goes through ``PlaybookService.execute_playbook`` (approval
workflow + ``app.playbooks.connectors``).

Audit records go to the persistent ``LedgerService`` when the engine has a DB
session (:meth:`PlaybookEngine.execute_async`); the synchronous :meth:`execute`
(used by the DB-less attack simulator) falls back to the in-memory ledger.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple
import structlog

from app.ledger.chain import get_ledger, LedgerEventTypes
from app.playbooks.connectors import preview_action

logger = structlog.get_logger()


class PlaybookEngine:
    """
    Plans a response playbook's steps against an incident context.

    Actions:
        block_ip      – destructive: validated + previewed, requires approval
        isolate_host  – destructive: validated + previewed, requires approval
        notify_team   – records a notification request
        log_action    – logs an arbitrary action for audit purposes
    """

    def __init__(self, db: Any = None):
        """``db``: optional AsyncSession; enables persistent ledger writes in ``execute_async``."""
        self.db = db

    # Maps action name → handler method name
    _ACTION_HANDLERS = {
        "block_ip": "_action_block_ip",
        "isolate_host": "_action_isolate_host",
        "notify_team": "_action_notify_team",
        "log_action": "_action_log_action",
    }

    def execute(
        self,
        playbook: Dict[str, Any],
        incident: Dict[str, Any],
    ) -> Dict[str, Any]:
        """Synchronous run; ledger records go to the in-memory ledger (no DB session)."""
        summary, events = self._plan(playbook, incident)
        for event in events:
            self._record_to_ledger(*event)
        return summary

    async def execute_async(
        self,
        playbook: Dict[str, Any],
        incident: Dict[str, Any],
    ) -> Dict[str, Any]:
        """Same as :meth:`execute`, recording to the persistent ``LedgerService`` when ``self.db`` is set."""
        summary, events = self._plan(playbook, incident)
        if self.db is None:
            for event in events:
                self._record_to_ledger(*event)
            return summary
        from app.services.ledger_service import LedgerService  # local: avoid import cycle

        ledger = LedgerService(self.db)
        for action_key, step_result, inc in events:
            await ledger.append_block(
                action_type=LedgerEventTypes.ACTION_TAKEN,
                actor="playbook_engine",
                resource_type="incident",
                resource_id=str(inc.get("id", "unknown")),
                data=self._ledger_data(action_key, step_result, inc),
            )
        return summary

    def _plan(
        self,
        playbook: Dict[str, Any],
        incident: Dict[str, Any],
    ) -> Tuple[Dict[str, Any], List[Tuple[str, Dict[str, Any], Dict[str, Any]]]]:
        """
        Execute every step in *playbook* using the *incident* as context.

        Args:
            playbook: Parsed playbook JSON (must contain ``steps``).
            incident: Incident data dict with fields like ``id``,
                      ``title``, ``iocs``, ``affected_assets``, etc.

        Returns:
            A summary dict::

                {
                    "playbook_id": str,
                    "incident_id": str,
                    "started_at": str,
                    "completed_at": str,
                    "steps_total": int,
                    "steps_executed": int,
                    "steps_skipped": int,
                    "results": [ { step‑level detail … }, … ]
                }
        """
        playbook_id = playbook.get("id", "unknown")
        incident_id = str(incident.get("id", "unknown"))

        logger.info(
            "Playbook execution started",
            playbook=playbook_id,
            incident=incident_id,
        )

        started_at = datetime.now(timezone.utc).isoformat()
        results: List[Dict[str, Any]] = []
        events: List[Tuple[str, Dict[str, Any], Dict[str, Any]]] = []
        steps_executed = 0
        steps_skipped = 0
        steps_awaiting_approval = 0

        steps = sorted(playbook.get("steps", []), key=lambda s: s.get("order", 0))

        for step in steps:
            step_name = step.get("name", "unnamed")
            action_type = step.get("action_type", "manual")

            if action_type != "automated":
                # Manual steps are recorded but not executed by the engine
                results.append(self._skip_result(step, reason="manual step"))
                steps_skipped += 1
                logger.info("Skipping manual step", step=step_name)
                continue

            # Derive the action key from the automation_script field
            action_key = self._resolve_action(step)
            handler_name = self._ACTION_HANDLERS.get(action_key)

            if handler_name is None:
                results.append(
                    self._skip_result(step, reason=f"unsupported action: {action_key}")
                )
                steps_skipped += 1
                logger.warning("Unsupported action", step=step_name, action=action_key)
                continue

            handler = getattr(self, handler_name)
            step_result = handler(step, incident)
            events.append((action_key, step_result, incident))
            results.append(step_result)
            if step_result["status"] == "executed":
                steps_executed += 1
            elif step_result["status"] == "approval_required":
                steps_awaiting_approval += 1
            else:
                steps_skipped += 1

        completed_at = datetime.now(timezone.utc).isoformat()

        summary = {
            "playbook_id": playbook_id,
            "incident_id": incident_id,
            "started_at": started_at,
            "completed_at": completed_at,
            "steps_total": len(steps),
            "steps_executed": steps_executed,
            "steps_skipped": steps_skipped,
            "steps_awaiting_approval": steps_awaiting_approval,
            "results": results,
        }

        logger.info(
            "Playbook plan completed",
            playbook=playbook_id,
            incident=incident_id,
            executed=steps_executed,
            skipped=steps_skipped,
            awaiting_approval=steps_awaiting_approval,
        )

        return summary, events

    # ------------------------------------------------------------------
    # Action handlers
    # ------------------------------------------------------------------

    def _destructive(self, action: str, step: Dict[str, Any], targets: List[Any]) -> Dict[str, Any]:
        """Validate + preview each target; never dispatch (needs human approval)."""
        previews, invalid = [], []
        for target in targets:
            try:
                previews.append(preview_action(action, target))
            except ValueError as e:
                invalid.append({"target": str(target), "error": str(e)})
        if not previews:
            reason = invalid[0]["error"] if invalid else f"no {action} targets on incident"
            result = self._step_result(step, status="invalid_target", detail=f"Not dispatched: {reason}")
        else:
            result = self._step_result(
                step,
                status="approval_required",
                detail=(f"Not dispatched: {action} on {', '.join(p['target'] for p in previews)} "
                        "requires human approval (run via POST /api/playbooks/{id}/execute)"),
            )
        result.update({"action": action, "previews": previews, "invalid_targets": invalid})
        return result

    def _action_block_ip(
        self, step: Dict[str, Any], incident: Dict[str, Any]
    ) -> Dict[str, Any]:
        return self._destructive("block_ip", step, list((incident.get("iocs") or {}).get("ips") or []))

    def _action_isolate_host(
        self, step: Dict[str, Any], incident: Dict[str, Any]
    ) -> Dict[str, Any]:
        return self._destructive("isolate_host", step, list(incident.get("affected_assets") or []))

    def _action_notify_team(
        self, step: Dict[str, Any], incident: Dict[str, Any]
    ) -> Dict[str, Any]:
        team = step.get("notify_targets") or ["soc_team"]
        incident_title = incident.get("title", "N/A")
        for t in team:
            logger.info(f"Notifying team {t} about incident: {incident_title}")
        return self._step_result(
            step, status="executed", detail=f"Notified teams: {team}"
        )

    def _action_log_action(
        self, step: Dict[str, Any], incident: Dict[str, Any]
    ) -> Dict[str, Any]:
        msg = step.get("description", step.get("name", "action"))
        logger.info(f"Log action: {msg} [incident={incident.get('id')}]")
        return self._step_result(step, status="executed", detail=f"Logged: {msg}")

    # ------------------------------------------------------------------
    # Ledger integration
    # ------------------------------------------------------------------

    @staticmethod
    def _ledger_data(action_key: str, step_result: Dict[str, Any], incident: Dict[str, Any]) -> Dict[str, Any]:
        action_labels = {
            "block_ip": "IP_BLOCK_APPROVAL_REQUIRED",
            "isolate_host": "HOST_ISOLATION_APPROVAL_REQUIRED",
            "notify_team": "TEAM_NOTIFIED",
            "log_action": "ACTION_LOGGED",
        }
        return {
            "action": action_labels.get(action_key, action_key.upper()),
            "status": step_result.get("status"),
            "target": step_result.get("detail", ""),
            "step": step_result.get("name"),
            "incident_id": str(incident.get("id", "unknown")),
            "timestamp": step_result.get("timestamp"),
        }

    @classmethod
    def _record_to_ledger(
        cls,
        action_key: str,
        step_result: Dict[str, Any],
        incident: Dict[str, Any],
    ) -> None:
        """In-memory ledger fallback for the DB-less synchronous path."""
        try:
            get_ledger().add_block(
                event_type=LedgerEventTypes.ACTION_TAKEN,
                data=cls._ledger_data(action_key, step_result, incident),
                actor="playbook_engine",
            )
        except Exception as exc:
            logger.error("Failed to record action to ledger", error=str(exc))

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    @staticmethod
    def _resolve_action(step: Dict[str, Any]) -> str:
        """Derive an action key from the step's automation_script field."""
        script: str = step.get("automation_script", "")
        # Strip path and extension: "block_iocs.py" -> "block_iocs"
        key = script.rsplit("/", 1)[-1].replace(".py", "")

        # Map known script names to supported action keys
        script_map = {
            "block_iocs": "block_ip",
            "notify_ir_team": "notify_team",
            "send_breach_notifications": "notify_team",
            "preserve_evidence": "log_action",
            "analyze_malware": "log_action",
            "network_scan": "log_action",
        }
        return script_map.get(key, key)

    @staticmethod
    def _step_result(
        step: Dict[str, Any],
        status: str,
        detail: str = "",
    ) -> Dict[str, Any]:
        return {
            "order": step.get("order"),
            "name": step.get("name"),
            "status": status,
            "detail": detail,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }

    @staticmethod
    def _skip_result(
        step: Dict[str, Any],
        reason: str,
    ) -> Dict[str, Any]:
        return {
            "order": step.get("order"),
            "name": step.get("name"),
            "status": "skipped",
            "detail": reason,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }

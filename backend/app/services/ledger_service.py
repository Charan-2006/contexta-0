"""
Contexta Backend - Ledger Service

DB-backed, append-only audit ledger persisted in the ``ledger_blocks`` table.

Hash chain (see ``LedgerBlock.calculate_hash``):
    data_hash  = SHA256(data_json)
    block_hash = SHA256(previous_hash + data_hash)

Every block's ``previous_hash`` is the ``block_hash`` of the latest *persisted*
block, read inside the same transaction that inserts the new block. The
UNIQUE constraints on ``block_number`` and ``block_hash`` make a fork impossible
at the database level: if two writers race for the same height, the loser's
SAVEPOINT is rolled back and it retries on top of the winner's block.
"""

from typing import List, Optional, Dict, Any, Tuple
from datetime import datetime
import json
import time

from sqlalchemy import select, func, or_, delete
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
import structlog

from app.models.ledger import LedgerBlock, GENESIS_PREVIOUS_HASH

logger = structlog.get_logger()

# How many times to retry an append that lost a race for the next block number.
MAX_APPEND_ATTEMPTS = 5


def block_payload(block: LedgerBlock) -> Dict[str, Any]:
    """Decode the stored JSON payload of a block (never raises)."""
    try:
        payload = json.loads(block.data)
        return payload if isinstance(payload, dict) else {"value": payload}
    except (TypeError, ValueError):
        return {"raw": block.data}


def block_event_data(block: LedgerBlock) -> Dict[str, Any]:
    """The event-specific data dict of a block (the genesis block has no nesting)."""
    payload = block_payload(block)
    inner = payload.get("data")
    return inner if isinstance(inner, dict) else payload


def block_to_dict(block: LedgerBlock) -> Dict[str, Any]:
    """
    Serialize a block for the API.

    Keeps the field names the frontend and the legacy in-memory ledger used
    (``index``, ``event_type``, ``prev_hash``/``previous_hash``, ``hash``) and adds
    the persisted columns.
    """
    ts = block.timestamp.isoformat() if block.timestamp else None
    return {
        "id": str(block.id) if block.id else None,
        "index": block.block_number,
        "block_number": block.block_number,
        "timestamp": ts,
        "event_type": block.action_type,
        "actor": block.actor,
        "resource_type": block.resource_type,
        "resource_id": block.resource_id,
        "data": block_event_data(block),
        "data_hash": block.data_hash,
        "prev_hash": block.previous_hash,
        "previous_hash": block.previous_hash,
        "hash": block.block_hash,
        "signature": None,
    }


class LedgerService:
    """
    Service for the persistent blockchain-style audit ledger.

    Provides:
    - Atomic appends chained to the latest persisted block
    - Full-chain and single-block cryptographic verification
    - Listing / filtering / search / stats / audit-trail export
    """

    def __init__(self, db: AsyncSession):
        """Initialize service with database session."""
        self.db = db

    # ── Reads ───────────────────────────────────────────────────────────────

    async def get_latest_block(self) -> Optional[LedgerBlock]:
        """Latest persisted block, or None if the ledger is empty."""
        result = await self.db.execute(
            select(LedgerBlock).order_by(LedgerBlock.block_number.desc()).limit(1)
        )
        return result.scalar_one_or_none()

    async def get_block_by_number(self, block_number: int) -> Optional[LedgerBlock]:
        """Get a specific block by number."""
        result = await self.db.execute(
            select(LedgerBlock).where(LedgerBlock.block_number == block_number)
        )
        return result.scalar_one_or_none()

    async def count_blocks(self) -> int:
        return (await self.db.scalar(select(func.count(LedgerBlock.id)))) or 0

    async def get_all_blocks(self) -> List[LedgerBlock]:
        result = await self.db.execute(select(LedgerBlock).order_by(LedgerBlock.block_number))
        return list(result.scalars().all())

    # ── Writes ──────────────────────────────────────────────────────────────

    async def initialize_ledger(self) -> LedgerBlock:
        """Ensure the deterministic genesis block exists and return it."""
        genesis = await self.get_block_by_number(0)
        if genesis:
            return genesis
        for attempt in range(MAX_APPEND_ATTEMPTS):
            try:
                async with self.db.begin_nested():
                    genesis = await self.get_block_by_number(0)
                    if genesis is None:
                        genesis = LedgerBlock.create_genesis_block()
                        self.db.add(genesis)
                        await self.db.flush()
                        logger.info("Created genesis block", hash=genesis.block_hash[:16])
                return genesis
            except IntegrityError:
                # Another writer created genesis concurrently; read theirs.
                if attempt == MAX_APPEND_ATTEMPTS - 1:
                    raise
        raise RuntimeError("unreachable")  # pragma: no cover

    async def append_block(
        self,
        action_type: str,
        actor: str,
        resource_type: Optional[str] = None,
        resource_id: Optional[str] = None,
        data: Optional[Dict[str, Any]] = None,
    ) -> LedgerBlock:
        """
        Append a block chained to the latest persisted block.

        Runs inside a SAVEPOINT on the caller's transaction, so the block commits
        (or rolls back) together with the business change it records. A lost race
        for the next ``block_number`` rolls back only the SAVEPOINT and retries.
        """
        actor = str(actor) if actor is not None else "system"
        resource_id = str(resource_id) if resource_id is not None else None

        for attempt in range(MAX_APPEND_ATTEMPTS):
            try:
                async with self.db.begin_nested():
                    latest = await self.get_latest_block()
                    if latest is None:
                        latest = LedgerBlock.create_genesis_block()
                        self.db.add(latest)
                        await self.db.flush()
                        logger.info("Created genesis block", hash=latest.block_hash[:16])

                    now = datetime.utcnow()
                    data_json = json.dumps(
                        {
                            "action_type": action_type,
                            "actor": actor,
                            "resource_type": resource_type,
                            "resource_id": resource_id,
                            "timestamp": now.isoformat(),
                            "data": data or {},
                        },
                        sort_keys=True,
                        default=str,
                    )
                    data_hash, block_hash = LedgerBlock.calculate_hash(latest.block_hash, data_json)

                    block = LedgerBlock(
                        block_number=latest.block_number + 1,
                        previous_hash=latest.block_hash,
                        data=data_json,
                        data_hash=data_hash,
                        block_hash=block_hash,
                        action_type=action_type,
                        actor=actor,
                        resource_type=resource_type,
                        resource_id=resource_id,
                        timestamp=now,
                    )
                    self.db.add(block)
                    await self.db.flush()
            except IntegrityError:
                if attempt == MAX_APPEND_ATTEMPTS - 1:
                    logger.error("Ledger append failed after retries", action=action_type)
                    raise
                logger.warning("Ledger append lost race; retrying", action=action_type, attempt=attempt + 1)
                continue

            logger.info(
                "Recorded to ledger",
                block_number=block.block_number,
                action=action_type,
                hash=block_hash[:16],
            )
            return block

        raise RuntimeError("unreachable")  # pragma: no cover

    async def record_action(
        self,
        action_type: str,
        actor: str,
        resource_type: str = None,
        resource_id: str = None,
        data: Dict[str, Any] = None,
    ) -> LedgerBlock:
        """Backward-compatible alias for :meth:`append_block`."""
        return await self.append_block(
            action_type=action_type,
            actor=actor,
            resource_type=resource_type,
            resource_id=resource_id,
            data=data,
        )

    async def reset_ledger(self, actor: str) -> LedgerBlock:
        """
        Delete every block and start a new chain (genesis + a ``ledger_reset`` block
        recording who reset it). Callers must enforce authorization/environment.
        """
        removed = await self.count_blocks()
        await self.db.execute(delete(LedgerBlock))
        await self.db.flush()
        block = await self.append_block(
            action_type="ledger_reset",
            actor=actor,
            resource_type="ledger",
            resource_id="ledger",
            data={"blocks_removed": removed},
        )
        logger.warning("Ledger reset", actor=actor, blocks_removed=removed)
        return block

    # ── Verification ────────────────────────────────────────────────────────

    async def verify_chain(self, start_block: int = 0, end_block: Optional[int] = None) -> Dict[str, Any]:
        """
        Verify the persisted hash chain.

        Checks: genesis anchor, contiguous block numbers, each block's data/block
        hash, and each ``previous_hash`` link. Read-only.
        """
        started = time.time()

        query = select(LedgerBlock).where(LedgerBlock.block_number >= start_block)
        if end_block is not None:
            query = query.where(LedgerBlock.block_number <= end_block)
        blocks = list((await self.db.execute(query.order_by(LedgerBlock.block_number))).scalars().all())

        issues: List[str] = []
        invalid_blocks: List[int] = []

        def flag(number: int, message: str) -> None:
            issues.append(message)
            if number not in invalid_blocks:
                invalid_blocks.append(number)

        previous: Optional[LedgerBlock] = None
        if blocks and start_block > 0:
            previous = await self.get_block_by_number(blocks[0].block_number - 1)
            if previous is None:
                flag(blocks[0].block_number, f"Block {blocks[0].block_number - 1} is missing")

        if blocks and start_block == 0:
            first = blocks[0]
            if first.block_number != 0:
                flag(first.block_number, "Genesis block (0) is missing")
            elif first.previous_hash != GENESIS_PREVIOUS_HASH:
                flag(0, "Genesis block has invalid previous_hash")

        for block in blocks:
            if not block.verify():
                flag(block.block_number, f"Block {block.block_number} hash is corrupted")
            if previous is not None:
                if block.block_number != previous.block_number + 1:
                    flag(
                        block.block_number,
                        f"Gap in chain between blocks {previous.block_number} and {block.block_number}",
                    )
                if block.previous_hash != previous.block_hash:
                    flag(block.block_number, f"Block {block.block_number} has broken chain link")
            previous = block

        valid = not issues
        result = {
            "valid": valid,
            "is_valid": valid,
            "blocks_verified": len(blocks),
            "invalid_blocks": invalid_blocks,
            "issues": issues or None,
            "verification_time": time.time() - started,
            "message": (
                "No blocks to verify" if not blocks
                else "Chain is valid" if valid
                else f"Found {len(invalid_blocks)} invalid blocks"
            ),
        }
        logger.info(
            "Chain verification complete",
            blocks_verified=len(blocks),
            valid=valid,
            invalid_count=len(invalid_blocks),
        )
        return result

    async def verify_block(self, block_number: int) -> Dict[str, Any]:
        """Verify one block's hashes and its link to the previous block."""
        block = await self.get_block_by_number(block_number)
        if block is None:
            return {"valid": False, "error": "Block index out of range", "block_index": block_number}

        hash_valid = block.verify()
        if block_number == 0:
            link_valid = block.previous_hash == GENESIS_PREVIOUS_HASH
        else:
            previous = await self.get_block_by_number(block_number - 1)
            link_valid = previous is not None and block.previous_hash == previous.block_hash

        return {
            "valid": hash_valid and link_valid,
            "hash_valid": hash_valid,
            "chain_link_valid": link_valid,
            "block_index": block_number,
        }

    # ── Queries ─────────────────────────────────────────────────────────────

    async def list_blocks(
        self,
        page: int = 1,
        page_size: int = 50,
        action_type: str = None,
        actor: str = None,
        resource_type: str = None,
        ascending: bool = False,
    ) -> Tuple[List[LedgerBlock], int]:
        """List blocks with pagination and optional filters."""
        skip = max(page - 1, 0) * page_size
        return await self.list_blocks_offset(
            skip=skip,
            limit=page_size,
            action_type=action_type,
            actor=actor,
            resource_type=resource_type,
            ascending=ascending,
        )

    async def list_blocks_offset(
        self,
        skip: int = 0,
        limit: int = 50,
        action_type: str = None,
        actor: str = None,
        resource_type: str = None,
        ascending: bool = True,
    ) -> Tuple[List[LedgerBlock], int]:
        """List blocks with skip/limit pagination and optional filters."""
        filters = []
        if action_type:
            filters.append(LedgerBlock.action_type == action_type)
        if actor:
            filters.append(LedgerBlock.actor == actor)
        if resource_type:
            filters.append(LedgerBlock.resource_type == resource_type)

        total = (await self.db.scalar(select(func.count(LedgerBlock.id)).where(*filters))) or 0

        order = LedgerBlock.block_number.asc() if ascending else LedgerBlock.block_number.desc()
        result = await self.db.execute(
            select(LedgerBlock).where(*filters).order_by(order).offset(skip).limit(limit)
        )
        return list(result.scalars().all()), total

    async def search_blocks(self, query: str, field: Optional[str] = None, limit: int = 100) -> List[LedgerBlock]:
        """Case-insensitive substring search over event type, actor and/or data."""
        pattern = f"%{query.lower()}%"
        columns = {
            "event_type": [LedgerBlock.action_type],
            "actor": [LedgerBlock.actor],
            "data": [LedgerBlock.data],
        }.get(field, [LedgerBlock.action_type, LedgerBlock.actor, LedgerBlock.data])

        result = await self.db.execute(
            select(LedgerBlock)
            .where(or_(*[func.lower(col).like(pattern) for col in columns]))
            .order_by(LedgerBlock.block_number)
            .limit(limit)
        )
        return list(result.scalars().all())

    async def get_actions_for_resource(self, resource_type: str, resource_id: str) -> List[LedgerBlock]:
        """Get all ledger entries for a specific resource."""
        result = await self.db.execute(
            select(LedgerBlock)
            .where(LedgerBlock.resource_type == resource_type)
            .where(LedgerBlock.resource_id == resource_id)
            .order_by(LedgerBlock.block_number)
        )
        return list(result.scalars().all())

    async def get_incident_blocks(self, incident_id: str) -> List[LedgerBlock]:
        """Blocks about an incident: resource_id match, or ``incident_id`` in the event data."""
        result = await self.db.execute(
            select(LedgerBlock)
            .where(
                or_(
                    (LedgerBlock.resource_type == "incident") & (LedgerBlock.resource_id == incident_id),
                    LedgerBlock.data.like(f"%{incident_id}%"),  # prefilter; exact check below
                )
            )
            .order_by(LedgerBlock.block_number)
        )
        return [
            b for b in result.scalars().all()
            if (b.resource_type == "incident" and b.resource_id == incident_id)
            or str(block_event_data(b).get("incident_id")) == incident_id
        ]

    async def get_chain_stats(self) -> Dict[str, Any]:
        """Totals, per-type/per-actor counts, timestamps and integrity status."""
        total = await self.count_blocks()

        by_type = dict(
            (await self.db.execute(
                select(LedgerBlock.action_type, func.count(LedgerBlock.id)).group_by(LedgerBlock.action_type)
            )).all()
        )
        by_actor = dict(
            (await self.db.execute(
                select(LedgerBlock.actor, func.count(LedgerBlock.id)).group_by(LedgerBlock.actor)
            )).all()
        )
        genesis = await self.get_block_by_number(0)
        latest = await self.get_latest_block()
        verification = await self.verify_chain()

        latest_ts = latest.timestamp.isoformat() if latest and latest.timestamp else None
        return {
            "total_blocks": total,
            "genesis_timestamp": genesis.timestamp.isoformat() if genesis and genesis.timestamp else None,
            "latest_timestamp": latest_ts,
            "last_block_timestamp": latest_ts,
            "latest_hash": latest.block_hash if latest else None,
            "events_by_type": by_type,
            "events_by_actor": by_actor,
            "chain_integrity": verification["valid"],
            "chain_valid": verification["valid"],
            "storage": "database",
        }

    async def export_chain(self) -> List[Dict[str, Any]]:
        return [block_to_dict(b) for b in await self.get_all_blocks()]

    async def export_audit_trail(self, incident_id: Optional[str] = None) -> Dict[str, Any]:
        blocks = await self.get_incident_blocks(incident_id) if incident_id else await self.get_all_blocks()
        verification = await self.verify_chain()
        return {
            "audit_trail_generated": datetime.utcnow().isoformat(),
            "total_entries": len(blocks),
            "chain_integrity_verified": verification["valid"],
            "entries": [
                {
                    "sequence": b.block_number,
                    "timestamp": b.timestamp.isoformat() if b.timestamp else None,
                    "event": b.action_type,
                    "actor": b.actor,
                    "resource_type": b.resource_type,
                    "resource_id": b.resource_id,
                    "details": block_event_data(b),
                    "hash": b.block_hash,
                    "prev_hash": b.previous_hash,
                }
                for b in blocks
            ],
        }

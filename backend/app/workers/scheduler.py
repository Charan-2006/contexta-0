"""
Contexta Backend - Background Task Scheduler

APScheduler-based background task scheduler for periodic jobs.
"""

from typing import Optional, Callable
from datetime import datetime, timezone
import asyncio
import structlog
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.interval import IntervalTrigger
from apscheduler.triggers.cron import CronTrigger

from app.config import get_settings

logger = structlog.get_logger()
settings = get_settings()

# Global scheduler instance
_scheduler: Optional[AsyncIOScheduler] = None


def get_scheduler() -> AsyncIOScheduler:
    """Get the global scheduler instance."""
    global _scheduler
    if _scheduler is None:
        _scheduler = AsyncIOScheduler()
    return _scheduler


def setup_scheduler() -> AsyncIOScheduler:
    """
    Set up and configure the background task scheduler.
    
    Returns:
        Configured scheduler instance
    """
    scheduler = get_scheduler()
    
    # Add default jobs
    _add_default_jobs(scheduler)
    
    # Start the scheduler
    if not scheduler.running:
        scheduler.start()
        logger.info("Background scheduler started")
    
    return scheduler


def shutdown_scheduler() -> None:
    """Shutdown the scheduler gracefully."""
    global _scheduler
    if _scheduler and _scheduler.running:
        _scheduler.shutdown(wait=True)
        logger.info("Background scheduler shutdown complete")
    _scheduler = None


def _add_default_jobs(scheduler: AsyncIOScheduler) -> None:
    """Add default background jobs to the scheduler."""
    
    # CVE collection job - uses configured interval
    scheduler.add_job(
        collect_cves_job,
        trigger=IntervalTrigger(hours=settings.cve_fetch_interval_hours),
        id="collect_cves",
        name="Collect CVEs from feeds",
        replace_existing=True
    )
    
    # Risk recalculation job - runs every 15 minutes
    scheduler.add_job(
        recalculate_risks_job,
        trigger=IntervalTrigger(minutes=15),
        id="recalculate_risks",
        name="Recalculate risk scores",
        replace_existing=True
    )
    
    # Log generation job (for demo) - runs every 5 minutes
    scheduler.add_job(
        generate_logs_job,
        trigger=IntervalTrigger(minutes=5),
        id="generate_logs",
        name="Generate demo SIEM logs",
        replace_existing=True
    )
    
    # Chain verification job - runs daily at 3 AM
    scheduler.add_job(
        verify_chain_job,
        trigger=CronTrigger(hour=3, minute=0),
        id="verify_chain",
        name="Verify blockchain integrity",
        replace_existing=True
    )
    
    # Digital twin sync job - runs every hour
    scheduler.add_job(
        sync_digital_twin_job,
        trigger=IntervalTrigger(hours=1),
        id="sync_digital_twin",
        name="Sync digital twin with assets",
        replace_existing=True
    )
    
    logger.info("Default background jobs registered")


async def collect_cves_job() -> None:
    """Background job to collect CVEs from threat feeds."""
    logger.info("Starting CVE collection job")
    
    try:
        from app.ingestion.cve_collector import CVECollector
        from app.services.cve_service import CVEService
        from app.database import AsyncSessionLocal
        
        collector = CVECollector()
        
        # Collect from both CISA KEV and NVD, merged and deduplicated
        all_cves = await collector.collect_all(days_back=7)
        await collector.close()
        
        logger.info("CVE collection complete", total_fetched=len(all_cves))
        
        # Persist to database
        stored = 0
        async with AsyncSessionLocal() as session:
            cve_service = CVEService(session)
            for cve_data in all_cves:
                try:
                    await cve_service.upsert_cve(cve_data)
                    stored += 1
                except Exception as e:
                    logger.warning("Failed to upsert CVE", cve_id=cve_data.get("cve_id"), error=str(e))
            await session.commit()
        
        logger.info("CVE persistence complete", stored=stored)
        
    except Exception as e:
        logger.error("CVE collection job failed", error=str(e))


async def recalculate_risks_job() -> None:
    """Background job to recalculate BWVS and dynamic priority scores across active risks."""
    logger.info("Starting risk recalculation job")

    try:
        from sqlalchemy import select
        from app.database import AsyncSessionLocal
        from app.models.risk import Risk, RiskStatus
        from app.services.risk_service import RiskService

        async with AsyncSessionLocal() as session:
            risk_service = RiskService(session)
            result = await session.execute(
                select(Risk).where(Risk.status != RiskStatus.RESOLVED)
            )
            risks = list(result.scalars().all())

            for risk in risks:
                await risk_service.calculate_bwvs(risk)
                await risk_service.calculate_priority_score(risk)

            if risks:
                await risk_service.update_top_10()

            await session.commit()
            logger.info("Risk recalculation complete", risks_updated=len(risks))

    except Exception as e:
        logger.error("Risk recalculation job failed", error=str(e))
        raise


async def generate_logs_job() -> None:
    """Background job to generate and persist demo SIEM logs in development mode."""
    if settings.app_env.lower() != "development":
        logger.info(
            "Skipping demo log generation outside development mode",
            app_env=settings.app_env,
        )
        return
    if not settings.fake_log_enabled:
        logger.info("Skipping demo log generation (FAKE_LOG_ENABLED=false)")
        return

    logger.info("Starting log generation job")

    try:
        from sqlalchemy import select
        from app.database import AsyncSessionLocal
        from app.ingestion.log_generator import FakeLogGenerator
        from app.models.asset import Asset
        from app.services.log_service import LogService

        async with AsyncSessionLocal() as session:
            asset_rows = await session.execute(
                select(Asset.id).where(Asset.is_active == True)
            )
            asset_ids = [row[0] for row in asset_rows.all()]

            generator = FakeLogGenerator()
            batch = generator.generate_batch(count=10, asset_ids=asset_ids or None)
            ingested = await LogService(session).ingest_logs(batch)
            await session.commit()

            logger.info("Log generation complete", logs_generated=len(ingested))

    except Exception as e:
        logger.error("Log generation job failed", error=str(e))
        raise


async def verify_chain_job() -> None:
    """Background job to verify blockchain integrity."""
    logger.info("Starting chain verification job")
    
    try:
        from app.database import AsyncSessionLocal
        from app.ledger.chain import LedgerEventTypes
        from app.services.ledger_service import LedgerService

        async with AsyncSessionLocal() as session:
            ledger = LedgerService(session)
            result = await ledger.verify_chain()

            if result["valid"]:
                logger.info(
                    "Chain verification passed",
                    blocks_verified=result["blocks_verified"]
                )
            else:
                logger.error(
                    "Chain verification FAILED",
                    issues=result["issues"]
                )

                # Log the failure to the persistent chain itself
                await ledger.append_block(
                    action_type=LedgerEventTypes.SYSTEM_CONFIG_CHANGED,
                    actor="system",
                    resource_type="ledger",
                    resource_id="ledger",
                    data={
                        "event": "chain_integrity_check_failed",
                        "issues": result["issues"]
                    },
                )
                await session.commit()

    except Exception as e:
        logger.error("Chain verification job failed", error=str(e))


async def sync_digital_twin_job() -> None:
    """Background job to rebuild the digital twin from persisted assets/topology_edges."""
    logger.info("Starting digital twin sync job")

    try:
        from app.twin.engine import get_twin_engine
        from app.services.topology_service import TopologyService
        from app.database import AsyncSessionLocal

        twin = get_twin_engine()

        async with AsyncSessionLocal() as session:
            source = await TopologyService(session).hydrate(twin)
            await session.commit()  # persists generated default edges, if any

        logger.info(
            "Digital twin sync complete",
            source=source,
            nodes=twin.graph.number_of_nodes(),
            edges=twin.graph.number_of_edges(),
        )

    except Exception as e:
        logger.error("Digital twin sync job failed", error=str(e))


def add_custom_job(
    func: Callable,
    job_id: str,
    trigger_type: str = "interval",
    **trigger_kwargs
) -> None:
    """
    Add a custom job to the scheduler.
    
    Args:
        func: Async function to run
        job_id: Unique job identifier
        trigger_type: 'interval' or 'cron'
        **trigger_kwargs: Arguments for the trigger (e.g., minutes=30)
    """
    scheduler = get_scheduler()
    
    if trigger_type == "interval":
        trigger = IntervalTrigger(**trigger_kwargs)
    elif trigger_type == "cron":
        trigger = CronTrigger(**trigger_kwargs)
    else:
        raise ValueError(f"Unknown trigger type: {trigger_type}")
    
    scheduler.add_job(
        func,
        trigger=trigger,
        id=job_id,
        replace_existing=True
    )
    
    logger.info("Custom job added", job_id=job_id, trigger_type=trigger_type)


def remove_job(job_id: str) -> bool:
    """
    Remove a job from the scheduler.
    
    Args:
        job_id: Job identifier to remove
        
    Returns:
        True if job was removed, False if not found
    """
    scheduler = get_scheduler()
    
    try:
        scheduler.remove_job(job_id)
        logger.info("Job removed", job_id=job_id)
        return True
    except Exception:
        logger.warning("Job not found for removal", job_id=job_id)
        return False


def get_job_status() -> list:
    """
    Get status of all scheduled jobs.
    
    Returns:
        List of job status dictionaries
    """
    scheduler = get_scheduler()
    
    jobs = []
    for job in scheduler.get_jobs():
        jobs.append({
            "id": job.id,
            "name": job.name,
            "next_run": job.next_run_time.isoformat() if job.next_run_time else None,
            "trigger": str(job.trigger)
        })
    
    return jobs

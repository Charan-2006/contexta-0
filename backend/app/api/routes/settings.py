"""
Contexta Backend - Platform Settings Routes

Provides authenticated read access and admin-only persisted configuration updates
backed by the `platform_settings` table.
"""

from datetime import datetime
from typing import Any, Dict, Optional
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
import structlog

from app.auth.jwt import TokenData, get_current_active_user, require_role
from app.database import get_db
from app.models.settings import PlatformSetting
from app.models.user import UserRole

logger = structlog.get_logger()
router = APIRouter()

DEFAULT_SETTINGS: Dict[str, Any] = {
    "fullName": "Security Operator",
    "email": "soc-admin@contexta.io",
    "department": "Security Operations Center",
    "role": "SOC Lead Analyst",
    "emailAlerts": True,
    "criticalAlerts": True,
    "weeklyReports": True,
    "alertThreshold": "high",
    "notificationFrequency": "realtime",
    "twoFactorAuth": True,
    "sessionTimeout": "480",
    "passwordExpiry": "90",
    "theme": "dark",
    "language": "en",
    "dateFormat": "YYYY-MM-DD",
    "timezone": "UTC",
    "dataRetention": "12",
    "autoBackup": True,
    "logLevel": "INFO",
}


class SettingsUpdateRequest(BaseModel):
    """Accepts either `{"settings": {...}}` or flat setting key/value pairs."""

    model_config = ConfigDict(extra="allow")

    settings: Optional[Dict[str, Any]] = None


class SettingsResponse(BaseModel):
    """Serialized platform settings payload."""

    settings: Dict[str, Any]
    persisted_keys: int
    updated_at: Optional[datetime] = None
    updated_by: Optional[str] = None


def _parse_user_uuid(user_id: Optional[str]) -> Optional[UUID]:
    if not user_id:
        return None
    try:
        return UUID(str(user_id))
    except (ValueError, TypeError):
        return None


async def _load_settings(db: AsyncSession) -> tuple[Dict[str, Any], int, Optional[datetime], Optional[str]]:
    merged = dict(DEFAULT_SETTINGS)
    result = await db.execute(select(PlatformSetting).order_by(PlatformSetting.updated_at.desc()))
    rows = list(result.scalars().all())
    for row in rows:
        merged[row.key] = row.value_json
    latest_at = rows[0].updated_at if rows else None
    latest_by = str(rows[0].updated_by) if rows and rows[0].updated_by else None
    return merged, len(rows), latest_at, latest_by


@router.get("", response_model=SettingsResponse)
@router.get("/", response_model=SettingsResponse, include_in_schema=False)
async def get_settings_endpoint(
    current_user: TokenData = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """Return persisted platform settings overlaid onto defaults."""
    merged, persisted_keys, latest_at, latest_by = await _load_settings(db)
    return SettingsResponse(
        settings=merged,
        persisted_keys=persisted_keys,
        updated_at=latest_at,
        updated_by=latest_by,
    )


@router.put("", response_model=SettingsResponse)
@router.put("/", response_model=SettingsResponse, include_in_schema=False)
async def update_settings_endpoint(
    payload: SettingsUpdateRequest,
    current_user: TokenData = Depends(require_role([UserRole.ADMIN])),
    db: AsyncSession = Depends(get_db),
):
    """Admin-only endpoint to persist platform configuration updates."""
    updates: Dict[str, Any] = {}
    if payload.settings:
        updates.update(payload.settings)
    if payload.model_extra:
        updates.update(payload.model_extra)

    user_uuid = _parse_user_uuid(current_user.user_id)
    now = datetime.utcnow()

    if updates:
        existing_rows = (
            await db.execute(
                select(PlatformSetting).where(PlatformSetting.key.in_(list(updates.keys())))
            )
        ).scalars().all()
        by_key = {row.key: row for row in existing_rows}

        for key, value in updates.items():
            clean_key = str(key)[:120]
            if clean_key in by_key:
                row = by_key[clean_key]
                row.value_json = value
                row.updated_by = user_uuid
                row.updated_at = now
            else:
                db.add(
                    PlatformSetting(
                        key=clean_key,
                        value_json=value,
                        updated_by=user_uuid,
                        created_at=now,
                        updated_at=now,
                    )
                )

        await db.flush()

    merged, persisted_keys, latest_at, latest_by = await _load_settings(db)
    logger.info(
        "Platform settings updated",
        keys_updated=list(updates.keys()),
        user_id=current_user.user_id,
    )
    return SettingsResponse(
        settings=merged,
        persisted_keys=persisted_keys,
        updated_at=latest_at,
        updated_by=latest_by,
    )

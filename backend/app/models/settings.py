"""
Contexta Backend - Platform Settings Model

Stores persisted SOC platform configuration entries by unique key.
"""

from sqlalchemy import Column, ForeignKey, JSON, String
from sqlalchemy import Uuid as UUID

from app.models.base import DBBaseModel


class PlatformSetting(DBBaseModel):
    """Persisted key-value platform configuration entry."""

    __tablename__ = "platform_settings"

    key = Column(String(120), unique=True, index=True, nullable=False)
    value_json = Column(JSON, default=dict, nullable=False)
    updated_by = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)

    def __repr__(self) -> str:
        return f"<PlatformSetting(key={self.key})>"

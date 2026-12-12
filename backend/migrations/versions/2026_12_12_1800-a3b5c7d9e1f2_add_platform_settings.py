"""add platform_settings table

Adds persisted key-value platform_settings table for PlatformSetting model.

Revision ID: a3b5c7d9e1f2
Revises: 9a4c6e2b1d70
Create Date: 2026-12-12 18:00:00+00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "a3b5c7d9e1f2"
down_revision: Union[str, None] = "9a4c6e2b1d70"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "platform_settings",
        sa.Column("key", sa.String(length=120), nullable=False),
        sa.Column("value_json", sa.JSON(), nullable=False),
        sa.Column("updated_by", sa.Uuid(), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["updated_by"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_platform_settings_id"), "platform_settings", ["id"], unique=False)
    op.create_index(op.f("ix_platform_settings_key"), "platform_settings", ["key"], unique=True)


def downgrade() -> None:
    op.drop_index(op.f("ix_platform_settings_key"), table_name="platform_settings")
    op.drop_index(op.f("ix_platform_settings_id"), table_name="platform_settings")
    op.drop_table("platform_settings")

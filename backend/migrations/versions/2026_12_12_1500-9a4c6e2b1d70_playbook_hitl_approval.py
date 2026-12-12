"""playbook human-in-the-loop approval

Adds the PENDING_APPROVAL execution status and approval columns to
playbook_executions.

Revision ID: 9a4c6e2b1d70
Revises: 7c1d2e3f4a5b
Create Date: 2026-12-12 15:00:00+00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '9a4c6e2b1d70'
down_revision: Union[str, None] = '7c1d2e3f4a5b'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

OLD_STATUSES = ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED')
NEW_STATUSES = ('PENDING', 'RUNNING', 'PENDING_APPROVAL', 'COMPLETED', 'FAILED', 'CANCELLED')


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == 'postgresql':
        # Native enum: add the new label (cannot run inside a transaction block on PG < 12).
        with op.get_context().autocommit_block():
            op.execute("ALTER TYPE playbookstatus ADD VALUE IF NOT EXISTS 'PENDING_APPROVAL'")

    with op.batch_alter_table('playbook_executions') as batch:
        if bind.dialect.name != 'postgresql':
            # Non-native enums (SQLite) are a VARCHAR + CHECK constraint; widen it.
            batch.alter_column(
                'status',
                existing_type=sa.Enum(*OLD_STATUSES, name='playbookstatus'),
                type_=sa.Enum(*NEW_STATUSES, name='playbookstatus'),
                existing_nullable=True,
            )
        batch.add_column(sa.Column('requires_approval', sa.Boolean(), nullable=False, server_default=sa.false()))
        batch.add_column(sa.Column('approved_by', sa.String(length=100), nullable=True))
        batch.add_column(sa.Column('approved_at', sa.DateTime(), nullable=True))
        batch.add_column(sa.Column('rejection_reason', sa.Text(), nullable=True))
        batch.add_column(sa.Column('pending_step_index', sa.Integer(), nullable=True))
        batch.add_column(sa.Column('dry_run_preview', sa.JSON(), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    # Executions paused for approval have no pre-HITL equivalent; mark them cancelled.
    op.execute("UPDATE playbook_executions SET status = 'CANCELLED' WHERE status = 'PENDING_APPROVAL'")
    with op.batch_alter_table('playbook_executions') as batch:
        batch.drop_column('dry_run_preview')
        batch.drop_column('pending_step_index')
        batch.drop_column('rejection_reason')
        batch.drop_column('approved_at')
        batch.drop_column('approved_by')
        batch.drop_column('requires_approval')
        if bind.dialect.name != 'postgresql':
            batch.alter_column(
                'status',
                existing_type=sa.Enum(*NEW_STATUSES, name='playbookstatus'),
                type_=sa.Enum(*OLD_STATUSES, name='playbookstatus'),
                existing_nullable=True,
            )
    # PostgreSQL cannot drop an enum label; 'PENDING_APPROVAL' remains unused in the type.

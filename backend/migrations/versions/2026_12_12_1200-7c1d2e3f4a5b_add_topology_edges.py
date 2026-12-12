"""add topology_edges

Revision ID: 7c1d2e3f4a5b
Revises: 2bf50e8453c6
Create Date: 2026-12-12 12:00:00+00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '7c1d2e3f4a5b'
down_revision: Union[str, None] = '2bf50e8453c6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('topology_edges',
    sa.Column('source_asset_id', sa.Uuid(), nullable=False),
    sa.Column('target_asset_id', sa.Uuid(), nullable=False),
    sa.Column('connection_type', sa.String(length=50), nullable=False),
    sa.Column('protocol', sa.String(length=50), nullable=False),
    sa.Column('port', sa.Integer(), nullable=True),
    sa.Column('weight', sa.Float(), nullable=False),
    sa.Column('metadata_json', sa.JSON(), nullable=True),
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('updated_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['source_asset_id'], ['assets.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['target_asset_id'], ['assets.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('source_asset_id', 'target_asset_id', name='uq_topology_edges_source_target')
    )
    op.create_index(op.f('ix_topology_edges_id'), 'topology_edges', ['id'], unique=False)
    op.create_index(op.f('ix_topology_edges_source_asset_id'), 'topology_edges', ['source_asset_id'], unique=False)
    op.create_index(op.f('ix_topology_edges_target_asset_id'), 'topology_edges', ['target_asset_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_topology_edges_target_asset_id'), table_name='topology_edges')
    op.drop_index(op.f('ix_topology_edges_source_asset_id'), table_name='topology_edges')
    op.drop_index(op.f('ix_topology_edges_id'), table_name='topology_edges')
    op.drop_table('topology_edges')

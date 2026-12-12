"""
Contexta Backend - Topology Model

Persistent directed edges of the Digital Twin network graph. Nodes are the
rows of ``assets``; each ``TopologyEdge`` is one directed connection
``source_asset_id -> target_asset_id`` (a bidirectional link is two rows).
"""

from sqlalchemy import Column, String, Integer, Float, JSON, ForeignKey, UniqueConstraint
from sqlalchemy import Uuid as UUID

from app.models.base import DBBaseModel


class TopologyEdge(DBBaseModel):
    """
    Directed network edge between two assets.

    Attributes:
        source_asset_id: Edge origin (assets.id)
        target_asset_id: Edge destination (assets.id)
        connection_type: network | trust | data_flow | ...
        protocol: Primary protocol (full list in metadata_json["protocols"])
        port: Optional destination port
        weight: Traversal cost (lower = easier for an attacker)
        metadata_json: Extra edge attributes (protocols list, origin, ...)
    """

    __tablename__ = "topology_edges"
    __table_args__ = (
        # DiGraph semantics: at most one edge per ordered pair of assets.
        UniqueConstraint("source_asset_id", "target_asset_id", name="uq_topology_edges_source_target"),
    )

    source_asset_id = Column(
        UUID(as_uuid=True), ForeignKey("assets.id", ondelete="CASCADE"), nullable=False, index=True
    )
    target_asset_id = Column(
        UUID(as_uuid=True), ForeignKey("assets.id", ondelete="CASCADE"), nullable=False, index=True
    )
    connection_type = Column(String(50), nullable=False, default="network")
    protocol = Column(String(50), nullable=False, default="tcp")
    port = Column(Integer, nullable=True)
    weight = Column(Float, nullable=False, default=1.0)
    metadata_json = Column(JSON, default=dict)

    def __repr__(self) -> str:
        return f"<TopologyEdge({self.source_asset_id} -> {self.target_asset_id}, {self.connection_type})>"

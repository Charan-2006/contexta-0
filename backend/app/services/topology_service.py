"""
Contexta Backend - Digital Twin Topology Service

Persists the Digital Twin graph and rebuilds the in-memory engine from it.

- Nodes  = active rows of ``assets``
- Edges  = rows of ``topology_edges`` (directed; bidirectional links are two rows)

Twin-facing attributes (node id, type, zone, criticality, vulnerabilities) that
don't map 1:1 onto ``Asset`` columns are stored under ``asset_metadata["twin"]``.
A twin node id that isn't a UUID (e.g. "web-01") is mapped to a deterministic
UUIDv5 asset id, so the same node id always resolves to the same asset row.
"""

import os
import uuid
from typing import Any, Dict, List, Optional, Tuple

import structlog
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.asset import Asset, AssetCriticality, AssetType, ExposureLevel
from app.models.topology import TopologyEdge
from app.twin.engine import DigitalTwinEngine

logger = structlog.get_logger()

# Namespace for deterministic asset ids derived from non-UUID twin node ids.
TWIN_NODE_NAMESPACE = uuid.UUID("6f1c3c0e-2b7e-4c58-9a51-7d0f5a1e9b42")

# backend/data/network_topology.json — optional file-based fallback when the DB has no assets.
DEFAULT_TOPOLOGY_FILE = os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
    "data",
    "network_topology.json",
)

# ── Asset <-> twin attribute mapping ───────────────────────────────────────

_CRIT_TO_TWIN = {
    AssetCriticality.PAYMENT_PAYROLL: "critical",
    AssetCriticality.CORE_BACKEND: "high",
    AssetCriticality.CRM_HR: "medium",
    AssetCriticality.DEV_TEST: "low",
}
_TWIN_TO_CRIT = {v: k for k, v in _CRIT_TO_TWIN.items()}

_EXPOSURE_TO_ZONE = {
    ExposureLevel.INTERNET_FACING: "dmz",
    ExposureLevel.VPN: "dmz",
    ExposureLevel.INTERNAL: "internal",
    ExposureLevel.ISOLATED: "restricted",
}
_ZONE_TO_EXPOSURE = {
    "dmz": ExposureLevel.INTERNET_FACING,
    "external": ExposureLevel.INTERNET_FACING,
    "vpn": ExposureLevel.VPN,
    "internal": ExposureLevel.INTERNAL,
    "restricted": ExposureLevel.ISOLATED,
    "isolated": ExposureLevel.ISOLATED,
}

_TWIN_TYPE_TO_ASSET_TYPE = {
    "firewall": AssetType.NETWORK_DEVICE,
    "router": AssetType.NETWORK_DEVICE,
    "switch": AssetType.NETWORK_DEVICE,
    "web_server": AssetType.SERVER,
    "iot": AssetType.IOT_DEVICE,
    "ics": AssetType.IOT_DEVICE,
}

# Zone tiers for default edge generation, outermost first.
_ZONE_TIERS = [("dmz", "external"), ("internal",), ("restricted", "isolated")]

# Default protocol/port for an auto-generated edge, keyed by the *target* asset type.
_DEFAULT_SERVICE_BY_TYPE = {
    AssetType.DATABASE: ("sql", 5432),
    AssetType.SERVER: ("https", 443),
    AssetType.APPLICATION: ("https", 443),
    AssetType.CLOUD_SERVICE: ("https", 443),
    AssetType.WORKSTATION: ("smb", 445),
    AssetType.NETWORK_DEVICE: ("tcp", None),
    AssetType.IOT_DEVICE: ("tcp", None),
}


def _enum_value(value: Any) -> Optional[str]:
    return value.value if hasattr(value, "value") else value


def node_id_to_asset_id(node_id: str) -> uuid.UUID:
    """Twin node id -> asset UUID (the UUID itself, or a deterministic UUIDv5)."""
    try:
        return uuid.UUID(str(node_id))
    except (ValueError, TypeError, AttributeError):
        return uuid.uuid5(TWIN_NODE_NAMESPACE, str(node_id))


def _twin_meta(asset: Asset) -> Dict[str, Any]:
    meta = asset.asset_metadata if isinstance(asset.asset_metadata, dict) else {}
    twin = meta.get("twin")
    return twin if isinstance(twin, dict) else {}


def asset_node_id(asset: Asset) -> str:
    return str(_twin_meta(asset).get("node_id") or asset.id)


def asset_to_node(asset: Asset) -> Dict[str, Any]:
    """Build a twin node dict from an Asset row (twin overrides win over derived values)."""
    twin = _twin_meta(asset)
    return {
        "id": asset_node_id(asset),
        "type": twin.get("type") or _enum_value(asset.asset_type) or "unknown",
        "name": asset.name,
        "criticality": twin.get("criticality") or _CRIT_TO_TWIN.get(asset.criticality, "medium"),
        "zone": twin.get("zone") or _EXPOSURE_TO_ZONE.get(asset.exposure_level, "internal"),
        "metadata": {
            **(twin.get("metadata") or {}),
            "asset_id": str(asset.id),
            "hostname": asset.hostname,
            "ip_address": asset.ip_address,
        },
    }


def edge_to_dict(edge: TopologyEdge, ids: Dict[uuid.UUID, str]) -> Optional[Dict[str, Any]]:
    source, target = ids.get(edge.source_asset_id), ids.get(edge.target_asset_id)
    if source is None or target is None:
        return None
    meta = edge.metadata_json if isinstance(edge.metadata_json, dict) else {}
    return {
        "source": source,
        "target": target,
        "type": edge.connection_type,
        "protocols": meta.get("protocols") or [edge.protocol],
        "weight": edge.weight,
        "port": edge.port,
        "edge_id": str(edge.id),
    }


class TopologyService:
    """Persistence + hydration for the Digital Twin graph."""

    def __init__(self, db: AsyncSession):
        self.db = db

    # ── Reads ───────────────────────────────────────────────────────────────

    async def _active_assets(self) -> List[Asset]:
        result = await self.db.execute(
            select(Asset).where(Asset.is_active.is_not(False)).order_by(Asset.name, Asset.id)
        )
        return list(result.scalars().all())

    async def _edges(self) -> List[TopologyEdge]:
        result = await self.db.execute(
            select(TopologyEdge).order_by(TopologyEdge.created_at, TopologyEdge.id)
        )
        return list(result.scalars().all())

    async def resolve_asset(self, node_id: str) -> Optional[Asset]:
        """Find the asset behind a twin node id (twin-created or inventory asset)."""
        return await self.db.get(Asset, node_id_to_asset_id(node_id))

    # ── Hydration ───────────────────────────────────────────────────────────

    async def hydrate(self, engine: DigitalTwinEngine, generate_default_edges: bool = True) -> str:
        """
        Rebuild ``engine`` from the database and return the snapshot source.

        - DB has assets: nodes from ``assets``; edges from ``topology_edges``. If there
          are no edges yet and ``generate_default_edges`` is set, deterministic default
          edges are generated and persisted first.
        - DB has zero assets: fall back to ``data/network_topology.json`` if present,
          otherwise the built-in sample network (in memory only, nothing persisted).
        """
        assets = await self._active_assets()

        if not assets:
            engine.clear()
            if os.path.isfile(DEFAULT_TOPOLOGY_FILE):
                engine.load_topology(DEFAULT_TOPOLOGY_FILE)
                engine.source = "file"
            else:
                engine.initialize_sample_network()
            logger.info("Digital twin hydrated from fallback topology", source=engine.source)
            return engine.source

        edges = await self._edges()
        if not edges and generate_default_edges:
            edges = await self.generate_default_edges(assets)

        nodes = [asset_to_node(a) for a in assets]
        ids = {a.id: asset_node_id(a) for a in assets}
        edge_dicts = [d for d in (edge_to_dict(e, ids) for e in edges) if d is not None]
        vulns = {
            asset_node_id(a): list(_twin_meta(a).get("vulnerabilities") or [])
            for a in assets
            if _twin_meta(a).get("vulnerabilities")
        }

        engine.load_snapshot(nodes, edge_dicts, vulns, source="database")
        return "database"

    async def generate_default_edges(self, assets: List[Asset]) -> List[TopologyEdge]:
        """
        Generate and persist a deterministic default topology between ``assets``.

        Assets are bucketed into zone tiers (dmz -> internal -> restricted) and
        sorted by (name, id). Within a tier, neighbours are linked both ways; each
        tier feeds the next non-empty tier round-robin, so every inner asset is
        reachable from the perimeter. Same assets in -> same edges out.
        """
        tiers: List[List[Asset]] = []
        for zones in _ZONE_TIERS:
            tier = sorted(
                (a for a in assets if asset_to_node(a)["zone"] in zones),
                key=lambda a: (a.name.lower(), str(a.id)),
            )
            if tier:
                tiers.append(tier)
        # Assets in unrecognised zones join the internal tier logic as their own tier.
        known = {z for zones in _ZONE_TIERS for z in zones}
        other = sorted(
            (a for a in assets if asset_to_node(a)["zone"] not in known),
            key=lambda a: (a.name.lower(), str(a.id)),
        )
        if other:
            tiers.append(other)

        pairs: List[Tuple[Asset, Asset, str]] = []
        seen = set()

        def link(src: Asset, dst: Asset, kind: str) -> None:
            key = (src.id, dst.id)
            if src.id != dst.id and key not in seen:
                seen.add(key)
                pairs.append((src, dst, kind))

        for tier in tiers:
            for a, b in zip(tier, tier[1:]):
                link(a, b, "network")
                link(b, a, "network")

        for outer, inner in zip(tiers, tiers[1:]):
            for i, src in enumerate(outer):
                link(src, inner[i % len(inner)], "network")
            for j, dst in enumerate(inner):
                link(outer[j % len(outer)], dst, "network")

        edges: List[TopologyEdge] = []
        for src, dst, kind in pairs:
            protocol, port = _DEFAULT_SERVICE_BY_TYPE.get(dst.asset_type, ("tcp", None))
            edges.append(
                TopologyEdge(
                    source_asset_id=src.id,
                    target_asset_id=dst.id,
                    connection_type=kind,
                    protocol=protocol,
                    port=port,
                    weight=1.0,
                    metadata_json={"protocols": [protocol], "origin": "auto_generated"},
                )
            )

        try:
            async with self.db.begin_nested():
                self.db.add_all(edges)
                await self.db.flush()
        except IntegrityError:
            # Another worker generated them concurrently; use theirs.
            logger.info("Default topology edges already generated concurrently")
            return await self._edges()

        logger.info("Generated default topology edges", assets=len(assets), edges=len(edges))
        return edges

    # ── Mutations ───────────────────────────────────────────────────────────

    async def upsert_asset(
        self,
        node_id: str,
        asset_type: str,
        name: str,
        criticality: str = "medium",
        zone: str = "internal",
        metadata: Optional[Dict[str, Any]] = None,
    ) -> Asset:
        """
        Create or update the asset behind a twin node.

        New assets get inventory columns mapped from the twin attributes. For an
        existing (inventory) asset only the twin overrides in ``asset_metadata["twin"]``
        are updated, so the twin never rewrites inventory data.
        """
        asset = await self.resolve_asset(node_id)
        twin_overrides = {
            "node_id": str(node_id),
            "type": asset_type,
            "criticality": criticality,
            "zone": zone,
            "metadata": metadata or {},
        }

        if asset is None:
            asset = Asset(
                id=node_id_to_asset_id(node_id),
                name=name or str(node_id),
                asset_type=self._map_asset_type(asset_type),
                exposure_level=_ZONE_TO_EXPOSURE.get((zone or "").lower(), ExposureLevel.INTERNAL),
                criticality=_TWIN_TO_CRIT.get((criticality or "").lower(), AssetCriticality.CRM_HR),
                is_active=True,
                asset_metadata={"twin": twin_overrides, "source": "digital_twin"},
            )
            self.db.add(asset)
        else:
            existing = _twin_meta(asset)
            twin_overrides["vulnerabilities"] = existing.get("vulnerabilities", [])
            meta = dict(asset.asset_metadata or {})
            meta["twin"] = twin_overrides  # reassign so SQLAlchemy sees the JSON change
            asset.asset_metadata = meta
            asset.is_active = True

        await self.db.flush()
        return asset

    async def upsert_edge(
        self,
        source_node_id: str,
        target_node_id: str,
        connection_type: str = "network",
        protocols: Optional[List[str]] = None,
        weight: float = 1.0,
        port: Optional[int] = None,
        bidirectional: bool = False,
        origin: str = "api",
    ) -> List[TopologyEdge]:
        """Persist a directed edge (and its reverse if ``bidirectional``). Raises LookupError."""
        source = await self.resolve_asset(source_node_id)
        target = await self.resolve_asset(target_node_id)
        missing = [n for n, a in ((source_node_id, source), (target_node_id, target)) if a is None]
        if missing:
            raise LookupError(f"Unknown twin node(s): {', '.join(missing)}")

        protocols = list(protocols or ["tcp"])
        pairs = [(source, target)] + ([(target, source)] if bidirectional else [])
        saved: List[TopologyEdge] = []
        for src, dst in pairs:
            result = await self.db.execute(
                select(TopologyEdge).where(
                    TopologyEdge.source_asset_id == src.id,
                    TopologyEdge.target_asset_id == dst.id,
                )
            )
            edge = result.scalar_one_or_none()
            if edge is None:
                edge = TopologyEdge(source_asset_id=src.id, target_asset_id=dst.id)
                self.db.add(edge)
            edge.connection_type = connection_type
            edge.protocol = protocols[0]
            edge.port = port
            edge.weight = weight
            edge.metadata_json = {"protocols": protocols, "origin": origin}
            saved.append(edge)

        await self.db.flush()
        return saved

    async def add_vulnerability(self, node_id: str, vulnerability: Dict[str, Any]) -> bool:
        """Persist a vulnerability on a twin node. Returns False if the node isn't persisted."""
        asset = await self.resolve_asset(node_id)
        if asset is None:
            return False
        meta = dict(asset.asset_metadata or {})
        twin = dict(_twin_meta(asset))
        twin.setdefault("node_id", str(node_id))
        vulns = [v for v in twin.get("vulnerabilities", []) if v.get("cve_id") != vulnerability.get("cve_id")]
        vulns.append(vulnerability)
        twin["vulnerabilities"] = vulns
        meta["twin"] = twin
        asset.asset_metadata = meta
        await self.db.flush()
        return True

    async def import_snapshot(self, data: Dict[str, Any]) -> Dict[str, int]:
        """
        Persist an exported twin snapshot: upsert every node as an asset and replace
        ``topology_edges`` with the snapshot's edges. Existing inventory assets that
        are not in the snapshot are left untouched (never deleted).
        """
        nodes = data.get("nodes", []) or []
        for node in nodes:
            node_id = node.get("id")
            if node_id is None:
                continue
            meta = {k: v for k, v in (node.get("metadata") or {}).items()
                    if k not in ("asset_id", "hostname", "ip_address")}
            await self.upsert_asset(
                node_id=str(node_id),
                asset_type=node.get("type", "unknown"),
                name=node.get("name", str(node_id)),
                criticality=node.get("criticality", "medium"),
                zone=node.get("zone", "internal"),
                metadata=meta,
            )

        await self.db.execute(delete(TopologyEdge))
        await self.db.flush()

        edge_count = 0
        for edge in data.get("edges", []) or []:
            try:
                saved = await self.upsert_edge(
                    source_node_id=str(edge["source"]),
                    target_node_id=str(edge["target"]),
                    connection_type=edge.get("type", "network"),
                    protocols=edge.get("protocols") or ["tcp"],
                    weight=edge.get("weight", 1.0),
                    port=edge.get("port"),
                    bidirectional=bool(edge.get("bidirectional", False)),
                    origin="import",
                )
                edge_count += len(saved)
            except (LookupError, KeyError):
                logger.warning("Skipping twin edge with unknown endpoint", edge=edge)

        vuln_count = 0
        for node_id, vulns in (data.get("vulnerabilities") or {}).items():
            for vuln in vulns or []:
                if await self.add_vulnerability(str(node_id), vuln):
                    vuln_count += 1

        return {"nodes": len(nodes), "edges": edge_count, "vulnerabilities": vuln_count}

    @staticmethod
    def _map_asset_type(twin_type: str) -> AssetType:
        key = (twin_type or "").lower()
        try:
            return AssetType(key)
        except ValueError:
            return _TWIN_TYPE_TO_ASSET_TYPE.get(key, AssetType.SERVER)


async def hydrate_twin_from_db(db: AsyncSession, engine: Optional[DigitalTwinEngine] = None) -> str:
    """Convenience wrapper: hydrate the singleton twin engine from ``db``."""
    from app.twin.engine import get_twin_engine

    return await TopologyService(db).hydrate(engine or get_twin_engine())

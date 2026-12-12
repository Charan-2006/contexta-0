"use client";

import { useEffect, useState } from "react";
import { twinApi } from "@/lib/api";
import { C, type ThreatRow, type TopologyEdge, type TopologyNode } from "./types";

interface SocTopologyCanvasProps {
  nodes?: TopologyNode[];
  edges?: TopologyEdge[];
  threats?: ThreatRow[];
  autoLoad?: boolean;
}

interface PositionedNode {
  id: string;
  label: string;
  zone: string;
  x: number;
  y: number;
  color: string;
}

export default function SocTopologyCanvas({
  nodes: propNodes,
  edges: propEdges,
  threats = [],
  autoLoad = false,
}: SocTopologyCanvasProps) {
  const [fetchedNodes, setFetchedNodes] = useState<TopologyNode[]>([]);
  const [fetchedEdges, setFetchedEdges] = useState<TopologyEdge[]>([]);

  useEffect(() => {
    if (!autoLoad || propNodes !== undefined) return;
    let cancelled = false;
    twinApi
      .exportTopology()
      .then((res) => {
        if (cancelled) return;
        setFetchedNodes(Array.isArray(res?.nodes) ? res.nodes : []);
        setFetchedEdges(Array.isArray(res?.edges) ? res.edges : []);
      })
      .catch(() => {
        // Leave topology empty if unavailable
      });
    return () => {
      cancelled = true;
    };
  }, [autoLoad, propNodes]);

  const rawNodes = propNodes !== undefined ? propNodes : fetchedNodes;
  const rawEdges = propEdges !== undefined ? propEdges : fetchedEdges;

  if (!rawNodes || rawNodes.length === 0) {
    return (
      <div
        style={{
          padding: 48,
          textAlign: "center",
          color: C.muted,
          fontSize: 12,
          fontFamily: "'JetBrains Mono', monospace",
        }}
      >
        No digital twin topology nodes loaded yet. Add assets or sync topology from the backend.
      </div>
    );
  }

  const zoneRank = (zone?: string): number => {
    const z = String(zone || "internal").toLowerCase();
    if (z === "external" || z === "dmz") return 0;
    if (z === "internal") return 1;
    return 2;
  };

  const byTier: TopologyNode[][] = [[], [], []];
  rawNodes.forEach((n) => {
    byTier[zoneRank(n.zone)].push(n);
  });

  const width = 640;
  const tierYs = [75, 225, 375];
  const positioned: PositionedNode[] = [];
  byTier.forEach((group, tierIdx) => {
    const y = tierYs[tierIdx];
    const step = width / (group.length + 1);
    group.forEach((n, idx) => {
      const crit = String(n.criticality || "medium").toLowerCase();
      const color =
        crit === "critical" ? C.red : crit === "high" ? C.orange : crit === "medium" ? C.yellow : C.green;
      positioned.push({
        id: n.id,
        label: n.name || n.id,
        zone: n.zone || "internal",
        x: Math.round(step * (idx + 1)),
        y,
        color,
      });
    });
  });

  const nodeMap = new Map(positioned.map((n) => [n.id, n]));
  const threatSources = new Set(
    threats
      .filter((t) => t.status !== "RESOLVED")
      .map((t) => String(t.src || "").toLowerCase())
  );

  return (
    <svg width="100%" viewBox="0 0 640 440" style={{ overflow: "visible" }}>
      <defs>
        <filter id="glow">
          <feGaussianBlur stdDeviation="3" result="coloredBlur" />
          <feMerge>
            <feMergeNode in="coloredBlur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {rawEdges.map((edge, i) => {
        const na = nodeMap.get(edge.source);
        const nb = nodeMap.get(edge.target);
        if (!na || !nb) return null;
        const attacked =
          threatSources.has(String(na.id).toLowerCase()) ||
          threatSources.has(String(nb.id).toLowerCase()) ||
          threatSources.has(String(na.label).toLowerCase()) ||
          threatSources.has(String(nb.label).toLowerCase());
        return (
          <line
            key={`${edge.source}-${edge.target}-${i}`}
            x1={na.x}
            y1={na.y}
            x2={nb.x}
            y2={nb.y}
            stroke={attacked ? C.red : C.border2}
            strokeWidth={attacked ? 1.5 : 1}
            strokeDasharray={attacked ? "4 3" : ""}
            opacity={0.7}
          />
        );
      })}
      {positioned.map((n) => {
        const attacked =
          threatSources.has(String(n.id).toLowerCase()) ||
          threatSources.has(String(n.label).toLowerCase());
        return (
          <g key={n.id}>
            {attacked && (
              <circle cx={n.x} cy={n.y} r={18} fill={C.red} opacity={0.18} filter="url(#glow)" />
            )}
            <circle
              cx={n.x}
              cy={n.y}
              r={11}
              fill={C.card}
              stroke={attacked ? C.red : n.color}
              strokeWidth={1.5}
            />
            <circle cx={n.x} cy={n.y} r={4.5} fill={attacked ? C.red : n.color} />
            <text
              x={n.x}
              y={n.y + 23}
              textAnchor="middle"
              fontSize={9}
              fill={C.muted}
              fontFamily="'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace"
            >
              {String(n.label).slice(0, 18)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

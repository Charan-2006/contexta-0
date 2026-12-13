"use client";

import AttackSimulator from "@/components/AttackSimulator";
import { Badge, Card, Label } from "./SocPrimitives";
import SocTopologyCanvas from "./SocTopologyCanvas";
import { C, type ThreatRow, type TwinGraphState } from "./types";

export default function SocDigitalTwinTab({
  twinGraph,
  threats,
}: {
  twinGraph: TwinGraphState;
  threats: ThreatRow[];
}) {
  const totalVulns = Number(twinGraph.stats?.total_vulnerabilities ?? 0);

  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "3fr 1fr", gap: 16 }}>
        <Card glow={C.cyan}>
          <Label color={C.cyan}>NETWORK TOPOLOGY — ASSETS WITH OPEN INCIDENTS</Label>
          <div style={{ display: "flex", gap: 12, marginBottom: 8, flexWrap: "wrap" }}>
            <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10, color: C.muted }}>
              <span style={{ color: C.red }}>──</span> Link to an affected asset
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10, color: C.muted }}>
              <span style={{ color: C.green }}>●</span> No open incident (colour = criticality)
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10, color: C.muted }}>
              <span style={{ color: C.red }}>●</span> Open incident on this asset
            </span>
          </div>
          <SocTopologyCanvas nodes={twinGraph.nodes} edges={twinGraph.edges} threats={threats} />
        </Card>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Card>
            <Label color={C.orange}>TOPOLOGY SUMMARY</Label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 8 }}>
              <div style={{ padding: "8px 10px", background: C.surface, borderRadius: 4 }}>
                <div style={{ color: C.muted, fontSize: 9 }}>NODES</div>
                <div style={{ color: C.cyan, fontSize: 16, fontWeight: 700 }}>{twinGraph.nodes.length}</div>
              </div>
              <div style={{ padding: "8px 10px", background: C.surface, borderRadius: 4 }}>
                <div style={{ color: C.muted, fontSize: 9 }}>EDGES</div>
                <div style={{ color: C.purple, fontSize: 16, fontWeight: 700 }}>{twinGraph.edges.length}</div>
              </div>
            </div>
            <div style={{ color: C.muted, fontSize: 10 }}>
              Source: {twinGraph.source || "hydrated backend graph"} · Vulnerabilities tracked: {totalVulns}
            </div>
          </Card>
          <Card>
            <Label color={C.purple}>NODE INVENTORY ({twinGraph.nodes.length})</Label>
            <div style={{ maxHeight: 260, overflowY: "auto" }}>
              {twinGraph.nodes.slice(0, 12).map((n) => (
                <div
                  key={n.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    padding: "5px 0",
                    borderBottom: `1px solid ${C.border}`,
                  }}
                >
                  <span style={{ color: C.text, fontSize: 11 }}>{n.name || n.id}</span>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <span style={{ color: C.muted, fontSize: 10 }}>{n.zone || "internal"}</span>
                    <Badge
                      label={String(n.criticality || "medium").toUpperCase()}
                      color={
                        n.criticality === "critical"
                          ? C.red
                          : n.criticality === "high"
                            ? C.orange
                            : C.green
                      }
                    />
                  </div>
                </div>
              ))}
              {twinGraph.nodes.length === 0 && (
                <div style={{ color: C.muted, fontSize: 11, padding: 8 }}>
                  No nodes loaded from /api/twin/export.
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>
      <div style={{ marginTop: 20 }}>
        <AttackSimulator />
      </div>
    </div>
  );
}

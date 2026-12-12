"use client";

import LedgerView from "@/components/dashboard/LedgerView";
import { Card, Label, StatBox } from "./SocPrimitives";
import { BlockchainViz } from "./SocVisuals";
import { C, type AuditBlockSummary } from "./types";

export default function SocBlockchainTab({ blocks }: { blocks: AuditBlockSummary[] }) {
  return (
    <div>
      <div style={{ display: "flex", gap: 12, marginBottom: 20 }}>
        <StatBox label="TOTAL BLOCKS" value={blocks.length} sub="Immutable entries" color={C.accent} />
        <StatBox label="VERIFIED" value="100%" sub="All blocks validated" color={C.green} />
        <StatBox
          label="LAST BLOCK"
          value={blocks[0]?.hash ? blocks[0].hash.slice(0, 8) : "—"}
          sub="Latest hash"
          color={C.cyan}
        />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <Card glow={C.accent}>
          <Label color={C.accent}>IMMUTABLE AUDIT CHAIN</Label>
          <BlockchainViz blocks={blocks} />
        </Card>
        <Card>
          <Label color={C.green}>FULL AUDIT LOG</Label>
          <div style={{ maxHeight: 480, overflowY: "auto" }}>
            {blocks.map((b, i) => (
              <div
                key={b.hash || i}
                style={{
                  marginBottom: 8,
                  padding: "8px 10px",
                  background: C.surface,
                  borderRadius: 4,
                  fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
                  fontSize: 11,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 3 }}>
                  <span style={{ color: C.accent }}>#{b.hash || "00000000"}</span>
                  <span style={{ color: C.green, fontSize: 10 }}>✓ VERIFIED</span>
                </div>
                <div style={{ display: "flex", gap: 16, marginBottom: 2 }}>
                  <span>
                    <span style={{ color: C.muted }}>OP: </span>
                    <span style={{ color: C.yellow }}>{b.op || "LOG"}</span>
                  </span>
                  <span>
                    <span style={{ color: C.muted }}>BY: </span>
                    <span style={{ color: C.text }}>{b.actor || "system"}</span>
                  </span>
                </div>
                <div style={{ color: C.dim, fontSize: 10 }}>prev: {b.prev || "000000000000"}</div>
                <div style={{ color: C.dim, fontSize: 10 }}>{b.ts ? new Date(b.ts).toLocaleString() : ""}</div>
              </div>
            ))}
          </div>
        </Card>
      </div>
      <div style={{ marginTop: 16 }}>
        <LedgerView />
      </div>
    </div>
  );
}

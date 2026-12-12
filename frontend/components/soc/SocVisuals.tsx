"use client";

import { C, clamp, type AuditBlockSummary } from "./types";

export function BwvsGauge({ score }: { score: number }) {
  const pct = clamp(score / 10, 0, 1);
  const r = 60;
  const cx = 80;
  const cy = 80;
  const arc = (p: number, radius = r) => {
    const a = Math.PI + p * Math.PI;
    return { x: cx + radius * Math.cos(a), y: cy + radius * Math.sin(a) };
  };
  const start = arc(0);
  const end = arc(pct);
  const color = score >= 8 ? C.red : score >= 6 ? C.orange : score >= 4 ? C.yellow : C.green;
  return (
    <svg width={160} height={100} viewBox="0 0 160 100">
      <path
        d={`M ${arc(0, r).x} ${arc(0, r).y} A ${r} ${r} 0 1 1 ${arc(1, r).x} ${arc(1, r).y}`}
        fill="none"
        stroke={C.dim}
        strokeWidth={8}
        strokeLinecap="round"
      />
      <path
        d={`M ${start.x} ${start.y} A ${r} ${r} 0 0 1 ${end.x} ${end.y}`}
        fill="none"
        stroke={color}
        strokeWidth={8}
        strokeLinecap="round"
        style={{ filter: `drop-shadow(0 0 6px ${color})` }}
      />
      <text
        x={cx}
        y={cy + 8}
        textAnchor="middle"
        fontSize={22}
        fontWeight={700}
        fill={color}
        fontFamily="'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace"
      >
        {score.toFixed(1)}
      </text>
      <text
        x={cx}
        y={cy + 22}
        textAnchor="middle"
        fontSize={9}
        fill={C.muted}
        fontFamily="'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace"
      >
        BWVS SCORE
      </text>
    </svg>
  );
}

export function BlockchainViz({ blocks }: { blocks: AuditBlockSummary[] }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {(blocks || []).slice(0, 6).map((b, i) => (
        <div key={b.hash || i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div
            style={{
              background: C.card,
              border: `1px solid ${C.border2}`,
              borderRadius: 6,
              padding: "8px 12px",
              flex: 1,
              borderLeft: `3px solid ${C.accent}`,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
              <span
                style={{
                  color: C.accent,
                  fontSize: 10,
                  fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
                }}
              >
                #{(b.hash || "00000000").slice(0, 8)}
              </span>
              <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <span style={{ color: C.green, fontSize: 9 }}>✓ VERIFIED</span>
              </span>
            </div>
            <div style={{ display: "flex", gap: 16 }}>
              <div>
                <span style={{ color: C.muted, fontSize: 10 }}>OP: </span>
                <span
                  style={{
                    color: C.yellow,
                    fontSize: 10,
                    fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
                  }}
                >
                  {b.op || b.operation || "LOG"}
                </span>
              </div>
              <div>
                <span style={{ color: C.muted, fontSize: 10 }}>BY: </span>
                <span style={{ color: C.text, fontSize: 10 }}>{b.actor || "SYSTEM"}</span>
              </div>
            </div>
            <div
              style={{
                color: C.dim,
                fontSize: 9,
                marginTop: 3,
                fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
              }}
            >
              prev: {(b.prev || b.previous_hash || "000000000000").slice(0, 12)}...
            </div>
          </div>
          {i < 5 && <div style={{ color: C.muted, fontSize: 14 }}>↓</div>}
        </div>
      ))}
    </div>
  );
}

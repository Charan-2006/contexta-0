"use client";

import { Card, Label, MiniBar } from "./SocPrimitives";
import { BwvsGauge } from "./SocVisuals";
import { C, SEV_COLORS, type ThreatRow } from "./types";

const BWVS_WEIGHTS = [
  { factor: "Base CVSS Score", weight: 0.2, color: C.red },
  { factor: "Exploit Activity", weight: 0.2, color: C.orange },
  { factor: "Asset Criticality", weight: 0.2, color: C.yellow },
  { factor: "Exposure Level", weight: 0.15, color: C.blue },
  { factor: "Business Impact", weight: 0.15, color: C.purple },
  { factor: "AI Relevance", weight: 0.1, color: C.cyan },
];

const BWVS_EXAMPLES = [
  { label: "CVE-2024-11791", cvss: 9.8, bwvs: 6.2, reason: "Non-internet-facing asset" },
  { label: "CVE-2024-34561", cvss: 5.4, bwvs: 9.1, reason: "Core payment processor" },
  { label: "CVE-2024-22190", cvss: 7.5, bwvs: 7.8, reason: "Active exploitation observed" },
  { label: "CVE-2024-55032", cvss: 8.1, bwvs: 4.3, reason: "Compensating controls active" },
];

export default function SocBwvsTab({ bwvsScore, threats }: { bwvsScore: number; threats: ThreatRow[] }) {
  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: 20, marginBottom: 20 }}>
        <Card
          glow={bwvsScore >= 7 ? C.red : C.yellow}
          style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 24 }}
        >
          <BwvsGauge score={bwvsScore} />
          <div
            style={{
              color: bwvsScore >= 8 ? C.red : bwvsScore >= 6 ? C.orange : C.yellow,
              fontSize: 12,
              letterSpacing: 2,
              marginTop: 8,
            }}
          >
            {bwvsScore >= 8
              ? "CRITICAL RISK"
              : bwvsScore >= 6
                ? "HIGH RISK"
                : bwvsScore >= 4
                  ? "MEDIUM RISK"
                  : "LOW RISK"}
          </div>
          <div style={{ color: C.muted, fontSize: 10, marginTop: 4 }}>
            Business-Weighted Vulnerability Score
          </div>
        </Card>
        <Card>
          <Label color={C.yellow}>BWVS SCORING WEIGHTS</Label>
          {BWVS_WEIGHTS.map((f) => (
            <div key={f.factor} style={{ marginBottom: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 3 }}>
                <span style={{ color: C.text, fontSize: 12 }}>{f.factor}</span>
                <span
                  style={{
                    color: f.color,
                    fontSize: 11,
                    fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
                  }}
                >
                  {Math.round(f.weight * 100)}%
                </span>
              </div>
              <MiniBar value={f.weight} max={0.25} color={f.color} />
            </div>
          ))}
          <div style={{ color: C.dim, fontSize: 10, lineHeight: 1.5 }}>
            BWVS = weighted sum of the six factors (each 0-10) × 10.
          </div>
        </Card>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <Card>
          <Label color={C.red}>HIGHEST BWVS THREATS</Label>
          {[...threats]
            .sort((a, b) => b.bwvs - a.bwvs)
            .slice(0, 8)
            .map((t) => (
              <div
                key={t.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "6px 0",
                  borderBottom: `1px solid ${C.border}`,
                }}
              >
                <div>
                  <span style={{ color: SEV_COLORS[t.severity] || C.cyan, fontSize: 12 }}>{t.type}</span>
                  <div style={{ color: C.muted, fontSize: 10 }}>{t.src}</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div
                    style={{
                      color: t.bwvs >= 7 ? C.red : C.yellow,
                      fontSize: 14,
                      fontWeight: 700,
                      fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
                    }}
                  >
                    {t.bwvs}
                  </div>
                  <MiniBar value={t.bwvs} max={10} color={t.bwvs >= 7 ? C.red : C.yellow} height={3} />
                </div>
              </div>
            ))}
        </Card>
        <Card>
          <Label color={C.purple}>BWVS vs CVSS COMPARISON</Label>
          <div style={{ color: C.muted, fontSize: 11, marginBottom: 12 }}>
            BWVS adds operational context to raw CVSS scores
          </div>
          {BWVS_EXAMPLES.map((r) => (
            <div key={r.label} style={{ marginBottom: 10, padding: "8px 10px", background: C.surface, borderRadius: 4 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <span
                  style={{
                    color: C.yellow,
                    fontSize: 11,
                    fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
                  }}
                >
                  {r.label}
                </span>
              </div>
              <div style={{ display: "flex", gap: 12, marginBottom: 4 }}>
                <div style={{ flex: 1 }}>
                  <span style={{ color: C.muted, fontSize: 10 }}>CVSS: </span>
                  <span style={{ color: C.orange }}>{r.cvss}</span>
                </div>
                <div style={{ flex: 1 }}>
                  <span style={{ color: C.muted, fontSize: 10 }}>BWVS: </span>
                  <span style={{ color: r.bwvs > r.cvss ? C.red : C.green }}>{r.bwvs}</span>
                </div>
              </div>
              <div style={{ color: C.muted, fontSize: 10, fontStyle: "italic" }}>{r.reason}</div>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}

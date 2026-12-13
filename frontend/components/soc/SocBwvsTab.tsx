"use client";

import { useEffect, useState } from "react";
import { risksApi, type BWVSComponents, type Risk } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { Badge, Card, EmptyState, ErrorNote, Label, MiniBar, SkeletonRows } from "./SocPrimitives";
import { BwvsGauge } from "./SocVisuals";
import { C, SEV_COLORS, type ThreatRow } from "./types";

const MONO = "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace";

/** Must match BWVSWeights in backend app/risk_engine/bwvs.py. */
const BWVS_FACTORS: ReadonlyArray<{ key: keyof BWVSComponents; factor: string; weight: number; color: string }> = [
  { key: "cvss_score", factor: "Base CVSS Score", weight: 0.2, color: C.red },
  { key: "exploit_activity", factor: "Exploit Activity", weight: 0.2, color: C.orange },
  { key: "asset_criticality", factor: "Asset Criticality", weight: 0.2, color: C.yellow },
  { key: "exposure_level", factor: "Exposure Level", weight: 0.15, color: C.blue },
  { key: "business_impact", factor: "Business Impact", weight: 0.15, color: C.purple },
  { key: "ai_relevance", factor: "AI Relevance", weight: 0.1, color: C.cyan },
];

/** Illustrative only: shows how context moves a score. Never mixed with live rows. */
const REFERENCE_EXAMPLES = [
  { label: "High CVSS, isolated asset", cvss: 9.8, bwvs: 62, reason: "Not reachable from the internet, low business impact" },
  { label: "Medium CVSS, payment system", cvss: 5.4, bwvs: 91, reason: "Actively exploited on a revenue-critical asset" },
];

const scoreColor = (score: number) => (score >= 80 ? C.red : score >= 60 ? C.orange : score >= 40 ? C.yellow : C.green);

function FactorBreakdown({ components }: { components: BWVSComponents }) {
  return (
    <div data-testid="bwvs-breakdown" style={{ marginTop: 8, background: C.surface, borderRadius: 4, padding: "8px 10px" }}>
      {BWVS_FACTORS.map(({ key, factor, weight, color }) => {
        const value = components[key];
        return (
          <div key={key} style={{ display: "grid", gridTemplateColumns: "130px 1fr 130px", gap: 10, alignItems: "center", marginBottom: 4 }}>
            <span style={{ color: C.muted, fontSize: 10 }}>{factor}</span>
            <MiniBar value={value} max={10} color={color} height={4} />
            <span style={{ color: C.text, fontSize: 10, fontFamily: MONO, textAlign: "right" }}>
              {value.toFixed(1)} × {weight.toFixed(2)} = {(value * weight * 10).toFixed(1)}
            </span>
          </div>
        );
      })}
      <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 5, display: "flex", justifyContent: "space-between", fontSize: 11 }}>
        <span style={{ color: C.muted }}>Sum = BWVS</span>
        <span style={{ color: scoreColor(components.final_bwvs), fontFamily: MONO, fontWeight: 700 }}>
          {components.final_bwvs.toFixed(1)} / 100
        </span>
      </div>
    </div>
  );
}

function ScoreRow({
  title,
  titleColor,
  subtitle,
  score,
  components,
}: {
  title: string;
  titleColor: string;
  subtitle: string;
  score: number | null;
  components?: BWVSComponents | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div data-testid="bwvs-row" style={{ padding: "8px 0", borderBottom: `1px solid ${C.border}` }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ color: titleColor, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</div>
          <div style={{ color: C.muted, fontSize: 10 }}>{subtitle}</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
          {score === null ? (
            <Badge label="NOT SCORED" color={C.dim} />
          ) : (
            <span style={{ color: scoreColor(score), fontSize: 14, fontWeight: 700, fontFamily: MONO }}>{score.toFixed(1)}</span>
          )}
          {components && (
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
              style={{ background: "none", border: `1px solid ${C.border2}`, color: C.accent, borderRadius: 4, padding: "2px 8px", fontSize: 10, cursor: "pointer" }}
            >
              {open ? "Hide factors" : "Show factors"}
            </button>
          )}
        </div>
      </div>
      {open && components && <FactorBreakdown components={components} />}
    </div>
  );
}

export default function SocBwvsTab({
  bwvsScore,
  threats,
  loaded,
}: {
  bwvsScore: number | null; // highest calculated score, 0-10
  threats: ThreatRow[];
  loaded: boolean;
}) {
  const [risks, setRisks] = useState<Risk[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    risksApi
      .getTop10()
      .then((res) => active && setRisks(res.risks))
      .catch((err) => active && setError(errorText(err, "Calculated risks could not be loaded")));
    return () => {
      active = false;
    };
  }, []);

  const sorted = [...threats].sort((a, b) => (b.risk?.bwvs_score ?? -1) - (a.risk?.bwvs_score ?? -1));
  const level =
    bwvsScore === null ? "NO SCORED RISKS" : bwvsScore >= 8 ? "CRITICAL RISK" : bwvsScore >= 6 ? "HIGH RISK" : bwvsScore >= 4 ? "MEDIUM RISK" : "LOW RISK";

  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: 20, marginBottom: 20 }}>
        <Card
          glow={bwvsScore === null ? undefined : scoreColor(bwvsScore * 10)}
          style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 24 }}
        >
          <BwvsGauge score={bwvsScore} />
          <div style={{ color: bwvsScore === null ? C.muted : scoreColor(bwvsScore * 10), fontSize: 12, letterSpacing: 2, marginTop: 8 }}>{level}</div>
          <div style={{ color: C.muted, fontSize: 10, marginTop: 4 }}>Highest calculated risk, 0-10 scale</div>
        </Card>
        <Card>
          <Label color={C.yellow}>BWVS SCORING WEIGHTS</Label>
          {BWVS_FACTORS.map((f) => (
            <div key={f.key} style={{ marginBottom: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 3 }}>
                <span style={{ color: C.text, fontSize: 12 }}>{f.factor}</span>
                <span style={{ color: f.color, fontSize: 11, fontFamily: MONO }}>{Math.round(f.weight * 100)}%</span>
              </div>
              <MiniBar value={f.weight} max={0.25} color={f.color} />
            </div>
          ))}
          <div style={{ color: C.dim, fontSize: 10, lineHeight: 1.5 }}>
            BWVS = weighted sum of the six factors (each 0-10) × 10, giving 0-100.
          </div>
        </Card>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <Card>
          <Label color={C.red}>INCIDENTS BY CALCULATED BWVS</Label>
          <div style={{ color: C.muted, fontSize: 11, marginBottom: 6 }}>
            Scores come from the risk each incident is linked to. Incidents without a linked risk are not scored.
          </div>
          {!loaded && <SkeletonRows rows={6} height={30} />}
          {loaded && sorted.length === 0 && <EmptyState title="No incidents recorded" />}
          <div style={{ maxHeight: 460, overflowY: "auto" }}>
            {sorted.map((t) => (
              <ScoreRow
                key={t.id}
                title={t.title}
                titleColor={SEV_COLORS[t.severity] || C.cyan}
                subtitle={[t.severity, t.risk?.cve_id, t.src].filter(Boolean).join(" · ")}
                score={t.risk ? t.risk.bwvs_score : null}
                components={t.risk?.bwvs_components}
              />
            ))}
          </div>
        </Card>
        <Card>
          <Label color={C.purple}>TOP CALCULATED RISKS — BWVS vs CVSS</Label>
          {error && <ErrorNote message={error} />}
          {!risks && !error && <SkeletonRows rows={6} height={30} />}
          {risks && risks.length === 0 && <EmptyState title="No risks calculated yet" hint="Risks appear when a tracked CVE matches an asset's software." />}
          <div style={{ maxHeight: 340, overflowY: "auto" }}>
            {(risks || []).map((r) => (
              <ScoreRow
                key={r.id}
                title={r.title}
                titleColor={C.text}
                subtitle={`CVSS ${typeof r.cve_data?.cvss_score === "number" ? r.cve_data.cvss_score.toFixed(1) : "n/a"}${r.asset_data?.name ? ` · ${String(r.asset_data.name)}` : ""}`}
                score={r.bwvs_score}
                components={r.bwvs_components}
              />
            ))}
          </div>
          <div data-testid="bwvs-reference" style={{ marginTop: 14, border: `1px dashed ${C.border2}`, borderRadius: 6, padding: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
              <Badge label="REFERENCE EXAMPLE" color={C.dim} />
              <span style={{ color: C.dim, fontSize: 10 }}>Illustrative values, not from your environment</span>
            </div>
            {REFERENCE_EXAMPLES.map((r) => (
              <div key={r.label} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "4px 0" }}>
                <div>
                  <div style={{ color: C.muted, fontSize: 11 }}>{r.label}</div>
                  <div style={{ color: C.dim, fontSize: 10 }}>{r.reason}</div>
                </div>
                <div style={{ color: C.muted, fontSize: 10, fontFamily: MONO, whiteSpace: "nowrap" }}>
                  CVSS {r.cvss} → BWVS {r.bwvs}
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

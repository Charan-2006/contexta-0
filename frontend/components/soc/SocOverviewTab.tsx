"use client";

import RiskHeatmap from "@/components/dashboard/RiskHeatmap";
import AssetRiskBadge from "@/components/common/AssetRiskBadge";
import type { ReportSummary } from "@/lib/api";
import { Badge, Card, Label, MiniBar, StatBox } from "./SocPrimitives";
import {
  ATTACK_TYPES,
  C,
  SEV_COLORS,
  formatMetricDuration,
  type AgentLogEntry,
  type AuditBlockSummary,
  type CveItem,
  type CveStats,
  type ThreatRow,
} from "./types";

interface SocOverviewTabProps {
  threats: ThreatRow[];
  selected: ThreatRow | null;
  onSelect: (t: ThreatRow | null) => void;
  onDiscuss: (riskName: string, incidentId?: string) => void;
  agentLogs: AgentLogEntry[];
  onRefresh: () => void;
  reportSummary: ReportSummary | null;
  cves: CveItem[];
  cveStats: CveStats;
  blocks: AuditBlockSummary[];
  bwvsScore: number;
  activeThreats: number;
  critCount: number;
}

export default function SocOverviewTab({
  threats,
  selected,
  onSelect,
  onDiscuss,
  agentLogs,
  onRefresh,
  reportSummary,
  cves,
  cveStats,
  blocks,
  bwvsScore,
  activeThreats,
  critCount,
}: SocOverviewTabProps) {
  const maxAttackCount = Math.max(
    ...ATTACK_TYPES.map((t) => threats.filter((x) => x.type === t).length),
    1
  );

  return (
    <div>
      <div style={{ display: "flex", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
        <StatBox
          label="ACTIVE THREATS"
          value={reportSummary?.incidents?.open ?? activeThreats}
          sub={`${reportSummary?.incidents?.total ?? threats.length} total incidents`}
          color={C.red}
        />
        <StatBox
          label="CRITICAL ALERTS"
          value={critCount}
          sub="Requires immediate action"
          color={C.orange}
        />
        <StatBox
          label="CVEs TRACKED"
          value={cveStats.total || cves.length}
          sub={`${cveStats.kev || cves.filter((c) => c.kev).length} in CISA KEV`}
          color={C.purple}
        />
        <StatBox
          label="MTTD"
          value={formatMetricDuration(reportSummary?.incidents?.mttd_seconds)}
          sub="Mean time to detect"
          color={C.cyan}
        />
        <StatBox
          label="RESOLVED INCIDENTS"
          value={reportSummary?.incidents?.resolved ?? 0}
          sub={`MTTR: ${formatMetricDuration(reportSummary?.incidents?.mttr_seconds)}`}
          color={C.accent}
        />
        <StatBox
          label="BWVS SCORE"
          value={bwvsScore}
          sub="Business risk index"
          color={bwvsScore >= 7 ? C.red : C.yellow}
        />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
        <Card glow={C.accent}>
          <Label color={C.accent}>LIVE THREAT STREAM</Label>
          <div style={{ maxHeight: 280, overflowY: "auto" }}>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "0.9fr 0.9fr 1.7fr 1.1fr",
                gap: 0,
                color: C.muted,
                fontSize: 10,
                letterSpacing: 1,
                padding: "4px 0",
                borderBottom: `1px solid ${C.border}`,
                marginBottom: 4,
              }}
            >
              <span>TYPE</span>
              <span>SEVERITY</span>
              <span>SOURCE / RISK</span>
              <span>STATUS</span>
            </div>
            {threats.slice(0, 20).map((t) => (
              <div
                key={t.id}
                className="ctx-row"
                onClick={() => onSelect(t === selected ? null : t)}
                style={{
                  display: "grid",
                  gridTemplateColumns: "0.9fr 0.9fr 1.7fr 1.1fr",
                  padding: "5px 0",
                  borderBottom: `1px solid ${C.border}`,
                  background: selected === t ? `${C.indigo}33` : "transparent",
                }}
              >
                <span style={{ color: SEV_COLORS[t.severity] || C.cyan, fontSize: 11 }}>{t.type}</span>
                <Badge label={t.severity} color={SEV_COLORS[t.severity] || C.cyan} />
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ color: C.muted, fontSize: 10 }}>{t.src}</span>
                  <AssetRiskBadge assetId={t.src} />
                </span>
                <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span
                    style={{
                      color:
                        t.status === "RESOLVED"
                          ? C.green
                          : t.status === "ESCALATED"
                            ? C.red
                            : C.yellow,
                      fontSize: 10,
                    }}
                  >
                    {t.status}
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onDiscuss(`${t.type} attack from ${t.src} — ${t.severity}`, t.id);
                    }}
                    style={{
                      background: `${C.accent}22`,
                      border: `1px solid ${C.accent}44`,
                      borderRadius: 3,
                      color: C.accent,
                      padding: "1px 6px",
                      fontSize: 9,
                      cursor: "pointer",
                      fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
                    }}
                  >
                    DISCUSS
                  </button>
                </span>
              </div>
            ))}
          </div>
        </Card>

        <Card glow={C.purple}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
            <Label color={C.purple}>SIEM LOG & AGENT ACTIVITY</Label>
            <button
              onClick={onRefresh}
              style={{
                background: "none",
                border: `1px solid ${C.border2}`,
                borderRadius: 4,
                color: C.muted,
                fontSize: 9,
                padding: "2px 8px",
                cursor: "pointer",
                fontFamily: "'JetBrains Mono', monospace",
              }}
            >
              ↻ REFRESH
            </button>
          </div>
          <div style={{ maxHeight: 280, overflowY: "auto" }}>
            {agentLogs.slice(0, 25).map((l, i) => (
              <div
                key={l.id || i}
                style={{
                  display: "flex",
                  gap: 8,
                  padding: "5px 0",
                  borderBottom: `1px solid ${C.border}`,
                  fontSize: 11,
                }}
              >
                <span style={{ color: C.muted, flexShrink: 0 }}>{l.ts}</span>
                <span style={{ color: l.color, flexShrink: 0, minWidth: 120 }}>{l.agent}</span>
                <span style={{ color: C.text }}>{l.msg}</span>
              </div>
            ))}
            {agentLogs.length === 0 && (
              <div style={{ color: C.muted, padding: 20, textAlign: "center" }}>
                No persisted SIEM logs yet. Ingest events via /api/logs/ingest.
              </div>
            )}
          </div>
        </Card>
      </div>

      <RiskHeatmap />

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 16 }}>
        <Card>
          <Label color={C.cyan}>ATTACK BREAKDOWN</Label>
          {ATTACK_TYPES.map((type) => {
            const count = threats.filter((t) => t.type === type).length;
            return (
              <div key={type} style={{ marginBottom: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 2 }}>
                  <span style={{ color: C.text, fontSize: 11 }}>{type}</span>
                  <span style={{ color: C.muted, fontSize: 11 }}>{count}</span>
                </div>
                <MiniBar value={count} max={maxAttackCount} color={C.cyan} />
              </div>
            );
          })}
        </Card>
        <Card>
          <Label color={C.yellow}>TOP CVEs (CISA KEV)</Label>
          {cves
            .filter((c) => c.kev)
            .slice(0, 6)
            .map((c) => (
              <div
                key={c.id}
                style={{
                  marginBottom: 8,
                  padding: "6px 8px",
                  background: C.surface,
                  borderRadius: 4,
                  borderLeft: `2px solid ${SEV_COLORS[c.severity] || C.cyan}`,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span
                    style={{
                      color: C.yellow,
                      fontSize: 11,
                      fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
                    }}
                  >
                    {c.id}
                  </span>
                  <span style={{ color: SEV_COLORS[c.severity] || C.cyan, fontSize: 10 }}>
                    CVSS {c.cvss}
                  </span>
                </div>
                <div style={{ color: C.muted, fontSize: 10 }}>{c.product}</div>
              </div>
            ))}
        </Card>
        <Card>
          <Label color={C.green}>RECENT AUDIT BLOCKS</Label>
          {blocks.slice(0, 5).map((b, i) => (
            <div key={b.hash || i} style={{ marginBottom: 6, padding: "6px 8px", background: C.surface, borderRadius: 4 }}>
              <div
                style={{
                  color: C.accent,
                  fontSize: 10,
                  fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
                }}
              >
                #{b.hash.slice(0, 10)}
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: C.yellow, fontSize: 10 }}>{b.op}</span>
                <span style={{ color: C.green, fontSize: 9 }}>✓</span>
              </div>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}

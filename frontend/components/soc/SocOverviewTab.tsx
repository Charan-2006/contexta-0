"use client";

import RiskHeatmap from "@/components/dashboard/RiskHeatmap";
import AssetRiskBadge from "@/components/common/AssetRiskBadge";
import type { ReportSummary } from "@/lib/api";
import { Badge, Card, EmptyState, Label, MiniBar, SkeletonRows, StatBox } from "./SocPrimitives";
import {
  ATTACK_TYPES,
  C,
  SEV_COLORS,
  formatMetricDuration,
  isOpenThreat,
  type AgentLogEntry,
  type AuditBlockSummary,
  type CveItem,
  type CveStats,
  type ThreatRow,
} from "./types";

/** Incidents whose text matches no known pattern are counted, not hidden. */
const ATTACK_CATEGORIES = [...ATTACK_TYPES, "Other"] as const;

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
  bwvsScore: number | null;
  activeThreats: number;
  critCount: number;
  loaded: boolean;
  cvesLoading: boolean;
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
  loaded,
  cvesLoading,
}: SocOverviewTabProps) {
  const kevCves = cves.filter((c) => c.kev);
  const ledger = reportSummary?.ledger_blocks;
  const maxAttackCount = Math.max(
    ...ATTACK_CATEGORIES.map((t) => threats.filter((x) => x.type === t).length),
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
          sub="Open critical incidents"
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
          value={bwvsScore ?? "—"}
          sub={bwvsScore === null ? "No scored risks" : "Highest risk, 0-10 scale"}
          color={bwvsScore !== null && bwvsScore >= 7 ? C.red : C.yellow}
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
              <span>INCIDENT / ASSET RISK</span>
              <span>STATUS</span>
            </div>
            {!loaded && <SkeletonRows rows={6} height={24} />}
            {loaded && threats.length === 0 && <EmptyState title="No incidents recorded" hint="Report one from Alerts Feed." />}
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
                <span style={{ minWidth: 0, paddingRight: 8 }}>
                  <span style={{ color: C.text, fontSize: 11, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={t.title}>
                    {t.title}
                  </span>
                  <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ color: C.muted, fontSize: 10 }}>{t.src}</span>
                    {t.assetIds[0] && <AssetRiskBadge assetId={t.assetIds[0]} />}
                  </span>
                </span>
                <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span
                    style={{
                      color:
                        isOpenThreat(t) ? C.yellow : C.green,
                      fontSize: 10,
                    }}
                  >
                    {t.status}
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onDiscuss(t.title, t.id);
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
            <Label color={C.purple}>SIEM LOG FEED</Label>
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
              loaded ? <EmptyState title="No SIEM logs yet" hint="Send events to POST /api/logs/ingest." /> : <SkeletonRows rows={6} />
            )}
          </div>
        </Card>
      </div>

      <RiskHeatmap />

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 16 }}>
        <Card>
          <Label color={C.cyan}>ATTACK BREAKDOWN</Label>
          {ATTACK_CATEGORIES.map((type) => {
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
          {cvesLoading && <SkeletonRows rows={5} height={36} />}
          {!cvesLoading && kevCves.length === 0 && <EmptyState title="No KEV entries tracked" />}
          {kevCves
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
          <Label color={ledger && !ledger.valid ? C.red : C.green}>
            {ledger ? `AUDIT LEDGER — ${ledger.valid ? `${ledger.blocks_verified} BLOCKS VERIFIED` : "INTEGRITY FAILED"}` : "RECENT AUDIT BLOCKS"}
          </Label>
          {!loaded && <SkeletonRows rows={5} height={36} />}
          {loaded && blocks.length === 0 && <EmptyState title="No audit blocks yet" />}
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
                <span style={{ color: C.dim, fontSize: 9 }}>Block {b.index}</span>
              </div>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}

"use client";

import AssetRiskBadge from "@/components/common/AssetRiskBadge";
import IncidentAnalysisPanel from "@/components/dashboard/IncidentAnalysisPanel";
import IncidentTimeline from "@/components/dashboard/IncidentTimeline";
import type { MlHealth, MlModelTelemetry } from "@/lib/api";
import SocMlModelsPanel, {
  ML_HEADLINE_METRIC,
  ML_METRIC_LABELS,
  ML_MODEL_COLORS,
  ML_MODEL_SHORT,
  fmtInt,
  fmtPct,
} from "./SocMlModelsPanel";
import { parseApiDate } from "@/lib/time";
import { Badge, Card, EmptyState, Label, SkeletonRows, StatBox } from "./SocPrimitives";
import { C, SEV_COLORS, type ThreatRow } from "./types";

interface SocSentinelTabProps {
  threats: ThreatRow[];
  selected: ThreatRow | null;
  onSelect: (t: ThreatRow | null) => void;
  onDiscuss: (riskName: string, incidentId?: string) => void;
  mlHealth: MlHealth | null;
  mlHealthError: string | null;
  mlStatusColor: string;
  mlModelsByKey: Record<string, MlModelTelemetry>;
  loaded: boolean;
}

export default function SocSentinelTab({
  threats,
  selected,
  onSelect,
  onDiscuss,
  mlHealth,
  mlHealthError,
  mlStatusColor,
  mlModelsByKey,
  loaded,
}: SocSentinelTabProps) {
  const selectedIncidentId = selected
    ? String(selected.id).split(".")[0]
    : threats[0]?.id
      ? String(threats[0].id)
      : "";

  return (
    <div style={{ minHeight: "calc(100vh - 120px)", display: "flex", flexDirection: "column" }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 12, marginBottom: 20 }}>
        {(["intrusion_xgb", "anomaly_iforest", "vuln_exploit_gb"] as const).map((key) => {
          const m = mlModelsByKey[key];
          const metric = ML_HEADLINE_METRIC[key];
          const metricLabel = (ML_METRIC_LABELS.find(([k]) => k === metric) || [metric, String(metric)])[1];
          return (
            <StatBox
              key={key}
              label={ML_MODEL_SHORT[key]}
              value={
                m
                  ? m.loaded
                    ? fmtPct(m[metric])
                    : "NOT LOADED"
                  : mlHealthError
                    ? "OFFLINE"
                    : "…"
              }
              sub={m ? `${metricLabel} · held-out test` : "Loading model telemetry"}
              color={m && !m.loaded ? C.red : ML_MODEL_COLORS[key] || C.cyan}
            />
          );
        })}
        <StatBox
          label="ML SERVICE"
          value={mlHealthError ? "UNREACHABLE" : mlHealth ? mlHealth.status : "…"}
          sub={
            mlHealth
              ? `${mlHealth.models_loaded}/${mlHealth.models_expected} models · ${fmtInt(
                  mlHealth.predictions_served
                )} predictions served`
              : "GET /api/ml/health"
          }
          color={mlStatusColor}
        />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 16, flex: 1, minHeight: 0 }}>
        <Card glow={C.red} style={{ display: "flex", flexDirection: "column", height: "100%" }}>
          <Label color={C.red}>DETECTED THREATS — ALL LAYERS</Label>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "0.8fr 0.8fr 0.8fr 2.6fr 0.6fr 0.8fr 0.7fr",
              color: C.muted,
              fontSize: 10,
              letterSpacing: 1,
              padding: "4px 0",
              borderBottom: `1px solid ${C.border}`,
              marginBottom: 4,
              flexShrink: 0,
            }}
          >
            <span>TIME</span>
            <span>TYPE</span>
            <span>SEVERITY</span>
            <span>INCIDENT / ASSET RISK</span>
            <span>BWVS</span>
            <span>STATUS</span>
            <span>ACTION</span>
          </div>
          <div style={{ flex: 1, overflowY: "scroll", marginRight: -12, paddingRight: 12 }}>
            {!loaded && <SkeletonRows rows={10} height={28} />}
            {loaded && threats.length === 0 && <EmptyState title="No incidents recorded" />}
            {threats.map((t) => (
              <div
                key={t.id}
                className="ctx-row"
                onClick={() => onSelect(t === selected ? null : t)}
                style={{
                  display: "grid",
                  gridTemplateColumns: "0.8fr 0.8fr 0.8fr 2.6fr 0.6fr 0.8fr 0.7fr",
                  padding: "5px 0",
                  borderBottom: `1px solid ${C.border}`,
                  background: selected === t ? `${C.indigo}33` : "transparent",
                  borderLeft:
                    selected === t
                      ? `2px solid ${SEV_COLORS[t.severity] || C.cyan}`
                      : "2px solid transparent",
                  alignItems: "center",
                }}
              >
                <span style={{ color: C.muted, fontSize: 10 }}>
                  {parseApiDate(t.ts)?.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) || "—"}
                </span>
                <span style={{ color: SEV_COLORS[t.severity] || C.cyan, fontSize: 11 }}>{t.type}</span>
                <Badge label={t.severity} color={SEV_COLORS[t.severity] || C.cyan} />
                <span style={{ minWidth: 0, paddingRight: 8 }}>
                  <span style={{ color: C.text, fontSize: 11, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={t.title}>
                    {t.title}
                  </span>
                  <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ color: C.muted, fontSize: 10 }}>{t.src}</span>
                    {t.assetIds[0] && <AssetRiskBadge assetId={t.assetIds[0]} />}
                  </span>
                </span>
                <span
                  style={{ color: t.risk ? C.text : C.dim, fontSize: 11 }}
                  title={t.risk ? `Linked risk: ${t.risk.title}` : "Not linked to a calculated risk"}
                >
                  {t.risk ? t.risk.bwvs_score.toFixed(1) : "—"}
                </span>
                <span style={{ color: C.muted, fontSize: 10 }}>{t.status}</span>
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
                    padding: "2px 8px",
                    fontSize: 9,
                    cursor: "pointer",
                    fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
                    letterSpacing: 1,
                  }}
                >
                  DISCUSS
                </button>
              </div>
            ))}
          </div>
        </Card>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Card glow={C.purple}>
            <Label color={C.purple}>TRAINED MODELS — HELD-OUT METRICS</Label>
            <SocMlModelsPanel health={mlHealth} error={mlHealthError} compact />
            <div style={{ marginTop: 12 }}>
              <IncidentAnalysisPanel incidentId={selectedIncidentId} />
            </div>
            <div style={{ marginTop: 12 }}>
              <IncidentTimeline incidentId={selectedIncidentId} />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

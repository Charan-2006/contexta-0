"use client";

import { AGENT_TYPES, type AgentStatusResponse, type AgentTelemetry, type MlHealth } from "@/lib/api";
import { formatTimeAgo } from "@/lib/time";
import SocMlModelsPanel, { fmtInt } from "./SocMlModelsPanel";
import { Badge, Card, EmptyState, ErrorNote, HealthRing, Label, MiniBar, SkeletonRows } from "./SocPrimitives";
import { AGENT_META, C, formatMetricDuration } from "./types";

const MONO = "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace";

const rateColor = (rate: number | null) => (rate === null ? C.dim : rate >= 0.9 ? C.green : rate >= 0.6 ? C.warning : C.red);
const sourceLabel = (generatedBy: string | null) => (generatedBy === "gemini" ? "LLM" : generatedBy === "fallback" ? "Rule-based" : generatedBy || "—");

function Metric({ label, value, sub, color }: { label: string; value: string; sub: string; color: string }) {
  return (
    <div style={{ background: C.card, border: `1px solid ${color}33`, borderRadius: 8, padding: "8px 10px" }}>
      <div style={{ color: C.muted, fontSize: 10, marginBottom: 4 }}>{label}</div>
      <div style={{ color, fontSize: 22, lineHeight: 1, fontWeight: 700, fontFamily: MONO }}>{value}</div>
      <div style={{ color: C.dim, fontSize: 10, marginTop: 6 }}>{sub}</div>
    </div>
  );
}

function AgentPlate({ agentKey, t }: { agentKey: string; t: AgentTelemetry }) {
  const meta = AGENT_META[agentKey];
  const stateColor = t.state === "operational" ? C.green : t.state === "error" ? C.red : C.dim;
  return (
    <div
      data-testid={`agent-${agentKey}`}
      style={{ background: C.surface, border: `1px solid ${C.border}`, borderLeft: `3px solid ${meta.color}`, borderRadius: 6, padding: "10px 12px" }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
        <div>
          <div style={{ color: C.text, fontSize: 12, fontWeight: 600 }}>{meta.label}</div>
          <div style={{ color: C.dim, fontSize: 10 }}>{meta.role}</div>
        </div>
        <Badge label={t.state.toUpperCase()} color={stateColor} />
      </div>
      {t.runs_total === 0 ? (
        <div style={{ color: C.dim, fontSize: 11 }}>No runs yet. Analyse an incident to collect telemetry.</div>
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, marginBottom: 3 }}>
            <span style={{ color: C.muted }}>Success rate, last {t.window_runs} run{t.window_runs === 1 ? "" : "s"}</span>
            <span style={{ color: rateColor(t.success_rate), fontFamily: MONO, fontWeight: 700 }}>
              {t.success_rate === null ? "—" : `${Math.round(t.success_rate * 100)}%`}
            </span>
          </div>
          <MiniBar value={t.success_rate ?? 0} max={1} color={rateColor(t.success_rate)} height={4} />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "2px 12px", marginTop: 8, fontSize: 10 }}>
            {[
              ["Total runs", fmtInt(t.runs_total)],
              ["Avg confidence", t.avg_confidence_percent === null ? "—" : `${Math.round(t.avg_confidence_percent)}%`],
              ["LLM / rule-based", `${t.llm_runs} / ${t.fallback_runs}`],
              ["Last run", formatTimeAgo(t.last_run_at)],
            ].map(([k, v]) => (
              <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                <span style={{ color: C.muted }}>{k}</span>
                <span style={{ color: C.text, fontFamily: MONO }}>{v}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default function SocAgentsHealthTab({
  agentStatus,
  agentStatusError,
  mlHealth,
  mlHealthError,
  mlStatusColor,
  onRefresh,
  onRefreshMl,
}: {
  agentStatus: AgentStatusResponse | null;
  agentStatusError: string | null;
  mlHealth: MlHealth | null;
  mlHealthError: string | null;
  mlStatusColor: string;
  onRefresh: () => void;
  onRefreshMl: () => void;
}) {
  const agents = AGENT_TYPES.flatMap((key) => {
    const telemetry = agentStatus?.agents?.[key]?.telemetry;
    return telemetry ? [{ key, telemetry }] : [];
  });
  // Overall = successful agent runs / all agent runs in the window, so agents that never ran don't count.
  const windowRuns = agents.reduce((n, a) => n + a.telemetry.window_runs, 0);
  const overall = windowRuns
    ? agents.reduce((n, a) => n + (a.telemetry.success_rate ?? 0) * a.telemetry.window_runs, 0) / windowRuns
    : null;
  const operational = agents.filter((a) => a.telemetry.state === "operational").length;
  const summary = agentStatus?.summary;
  const activity = agentStatus?.recent_activity || [];

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1.45fr 1fr", gap: 16, alignItems: "start" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <Card glow={C.green}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6 }}>
            <Label color={C.green}>AI AGENTS HEALTH — MEASURED FROM STORED RUNS</Label>
            {agentStatus && (
              <Badge
                label={agentStatus.llm_configured ? "LLM CONFIGURED" : "NO LLM KEY: RULE-BASED MODE"}
                color={agentStatus.llm_configured ? C.green : C.warning}
              />
            )}
          </div>
          {agentStatusError && (
            <div style={{ marginBottom: 12 }}>
              <ErrorNote message={`${agentStatusError}${agentStatus ? " Showing the last telemetry received." : ""}`} onRetry={onRefresh} />
            </div>
          )}
          {!agentStatus && !agentStatusError && <SkeletonRows rows={5} height={56} />}
          {agentStatus && summary && (
            <>
              <div
                style={{
                  display: "grid", gridTemplateColumns: "1.3fr 1fr 1fr 1fr", gap: 10, alignItems: "stretch",
                  background: C.surface, border: `1px solid ${C.cyan}33`, borderRadius: 10, padding: "10px 12px", marginBottom: 12,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }} data-testid="agents-overall">
                  <HealthRing value={overall === null ? null : overall * 100} color={rateColor(overall)} />
                  <div>
                    <div style={{ color: C.text, fontSize: 12 }}>Success rate</div>
                    <div style={{ color: C.muted, fontSize: 10 }}>
                      {windowRuns ? `${windowRuns} recent agent runs` : "No runs recorded"}
                    </div>
                  </div>
                </div>
                <Metric label="Agents operational" value={`${operational}/${agents.length}`} sub="Last run succeeded" color={C.cyan} />
                <Metric label="Analyses" value={fmtInt(summary.runs_total)} sub={`${summary.runs_last_24h} in the last 24 h`} color={C.purple} />
                <Metric
                  label="Avg duration"
                  value={formatMetricDuration(summary.avg_duration_seconds)}
                  sub={`Last run ${formatTimeAgo(summary.last_run_at)}`}
                  color={C.blue}
                />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                {agents.map((a) => (
                  <AgentPlate key={a.key} agentKey={a.key} t={a.telemetry} />
                ))}
              </div>
            </>
          )}
        </Card>

        <Card glow={C.purple}>
          <Label color={C.purple}>MULTI-AGENT COLLABORATION LOG</Label>
          {!agentStatus && !agentStatusError && <SkeletonRows rows={4} />}
          {agentStatus && activity.length === 0 && (
            <EmptyState title="No agent activity yet" hint="Run an analysis from Alerts Feed or Sentinel AI." />
          )}
          <div style={{ maxHeight: 320, overflowY: "auto" }}>
            {activity.map((a) => {
              const meta = AGENT_META[a.agent_type] || { label: a.agent_type, color: C.cyan };
              const failed = a.status === "error";
              return (
                <div
                  key={a.id}
                  style={{ display: "grid", gridTemplateColumns: "64px 140px 1fr", gap: 10, padding: "6px 0", borderBottom: `1px solid ${C.border}`, fontSize: 11 }}
                >
                  <span style={{ color: C.muted, fontSize: 10 }}>{formatTimeAgo(a.created_at)}</span>
                  <span style={{ color: failed ? C.red : meta.color }}>
                    {meta.label}
                    <span style={{ color: C.dim, display: "block", fontSize: 9 }}>
                      {failed ? "FAILED" : sourceLabel(a.generated_by)} · {Math.round(a.confidence_percent)}%
                    </span>
                  </span>
                  <span style={{ color: C.text, overflowWrap: "anywhere" }}>
                    {a.summary || "No summary recorded"}
                    <span style={{ color: C.dim, display: "block", fontSize: 10 }}>{a.incident_title}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      <Card glow={C.cyan}>
        <Label color={C.cyan}>MODEL HEALTH — TRAINED MODELS</Label>
        <div
          style={{
            background: C.surface, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 10px",
            marginBottom: 10, display: "flex", justifyContent: "space-between", alignItems: "center",
          }}
        >
          <div>
            <div style={{ color: C.muted, fontSize: 10 }}>Status</div>
            <div style={{ color: mlStatusColor, fontSize: 12, letterSpacing: 1 }}>
              {mlHealthError ? "UNREACHABLE" : mlHealth ? mlHealth.status : "LOADING"}
            </div>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
            {mlHealth?.model_version && <Badge label={`v${mlHealth.model_version}`} color={C.purple} />}
            {mlHealth && <Badge label={`${mlHealth.models_loaded}/${mlHealth.models_expected} LOADED`} color={mlStatusColor} />}
            {mlHealth && (
              <span data-testid="ml-predictions">
                <Badge label={`${fmtInt(mlHealth.predictions_served)} PREDICTIONS`} color={C.cyan} />
              </span>
            )}
          </div>
        </div>
        <SocMlModelsPanel health={mlHealth} error={mlHealthError} onInference={onRefreshMl} />
      </Card>
    </div>
  );
}

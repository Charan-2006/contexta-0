"use client";

import type { MlHealth } from "@/lib/api";
import SocMlModelsPanel, { fmtInt } from "./SocMlModelsPanel";
import {
  AgentHealthPlate,
  Badge,
  Card,
  HealthRing,
  Label,
  ThroughputSpark,
} from "./SocPrimitives";
import { C, type AgentLogEntry, type AiAgentHealthSummary } from "./types";

export default function SocAgentsHealthTab({
  aiAgentHealth,
  agentLogs,
  mlHealth,
  mlHealthError,
  mlStatusColor,
}: {
  aiAgentHealth: AiAgentHealthSummary;
  agentLogs: AgentLogEntry[];
  mlHealth: MlHealth | null;
  mlHealthError: string | null;
  mlStatusColor: string;
}) {
  const ringColor =
    aiAgentHealth.overallScore >= 85
      ? C.green
      : aiAgentHealth.overallScore >= 70
        ? C.warning
        : C.red;

  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "1.45fr 1fr", gap: 16, alignItems: "stretch" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 16, height: "100%" }}>
          <Card glow={C.green}>
            <Label color={C.green}>AGENTS HEALTH — DYNAMIC</Label>
            <div
              style={{
                background: `linear-gradient(135deg, ${C.surface}, ${C.card})`,
                border: `1px solid ${C.cyan}33`,
                borderRadius: 10,
                padding: "10px 12px",
                marginBottom: 12,
              }}
            >
              <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr 1fr 1fr", gap: 10, alignItems: "center" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <HealthRing value={aiAgentHealth.overallScore} color={ringColor} />
                  <div>
                    <div style={{ color: C.muted, fontSize: 10 }}>Overall Health</div>
                    <div style={{ color: C.text, fontSize: 12 }}>Live agent readiness</div>
                  </div>
                </div>
                <div style={{ background: C.card, border: `1px solid ${C.cyan}33`, borderRadius: 8, padding: "8px 10px" }}>
                  <div style={{ color: C.muted, fontSize: 10, marginBottom: 4 }}>Agents Online</div>
                  <div
                    style={{
                      color: C.cyan,
                      fontSize: 24,
                      lineHeight: 1,
                      fontWeight: 700,
                      fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
                    }}
                  >
                    {aiAgentHealth.activeCount}/{aiAgentHealth.totalAgents}
                  </div>
                </div>
                <div style={{ background: C.card, border: `1px solid ${C.indigo}44`, borderRadius: 8, padding: "8px 10px" }}>
                  <div style={{ color: C.text, fontSize: 11, fontWeight: 600, letterSpacing: 0.5, marginBottom: 4 }}>
                    Throughput
                  </div>
                  <ThroughputSpark value={aiAgentHealth.throughputPerMin} />
                  <div
                    style={{
                      color: C.cyan,
                      fontSize: 14,
                      marginTop: 6,
                      fontWeight: 700,
                      fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
                    }}
                  >
                    {aiAgentHealth.throughputPerMin}/min
                  </div>
                </div>
                <div style={{ background: C.card, border: `1px solid ${C.blue}44`, borderRadius: 8, padding: "8px 10px" }}>
                  <div style={{ color: C.muted, fontSize: 10, marginBottom: 4 }}>Avg Response Age</div>
                  <div
                    style={{
                      color: C.blue,
                      fontSize: 24,
                      lineHeight: 1,
                      fontWeight: 700,
                      fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
                    }}
                  >
                    {aiAgentHealth.avgRecencySec}s
                  </div>
                  <div style={{ color: C.dim, fontSize: 10, marginTop: 6 }}>Processing latency</div>
                </div>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {aiAgentHealth.perAgent.map((a) => (
                <AgentHealthPlate key={a.id} agent={a} />
              ))}
            </div>
          </Card>

          <Card glow={C.purple} style={{ marginTop: "auto" }}>
            <Label color={C.purple}>MULTI-AGENT COLLABORATION LOG</Label>
            <div style={{ maxHeight: 320, overflowY: "auto" }}>
              {agentLogs.map((l, i) => (
                <div
                  key={l.id || i}
                  style={{
                    display: "flex",
                    gap: 12,
                    padding: "5px 0",
                    borderBottom: `1px solid ${C.border}`,
                    alignItems: "center",
                  }}
                >
                  <span style={{ color: C.muted, fontSize: 10, flexShrink: 0, width: 70 }}>{l.ts}</span>
                  <span style={{ color: l.color, fontSize: 11, flexShrink: 0, minWidth: 150 }}>{l.agent}</span>
                  <span style={{ color: C.text, fontSize: 11 }}>{l.msg}</span>
                </div>
              ))}
              {agentLogs.length === 0 && (
                <div style={{ color: C.muted, padding: 30, textAlign: "center" }}>Agents initializing...</div>
              )}
            </div>
          </Card>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16, height: "100%" }}>
          <Card glow={C.cyan} style={{ height: "100%", display: "flex", flexDirection: "column" }}>
            <Label color={C.cyan}>MODEL HEALTH — TRAINED MODELS</Label>
            <div
              style={{
                background: C.surface,
                border: `1px solid ${C.border}`,
                borderRadius: 6,
                padding: "8px 10px",
                marginBottom: 10,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <div style={{ color: C.muted, fontSize: 10 }}>Status</div>
                <div style={{ color: mlStatusColor, fontSize: 12, letterSpacing: 1 }}>
                  {mlHealth ? mlHealth.status : mlHealthError ? "UNREACHABLE" : "LOADING"}
                </div>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                {mlHealth?.model_version && <Badge label={`v${mlHealth.model_version}`} color={C.purple} />}
                {mlHealth && (
                  <Badge label={`${mlHealth.models_loaded}/${mlHealth.models_expected} LOADED`} color={mlStatusColor} />
                )}
                {mlHealth && <Badge label={`${fmtInt(mlHealth.predictions_served)} PREDICTIONS`} color={C.cyan} />}
              </div>
            </div>
            <div style={{ flex: 1, overflowY: "auto" }}>
              <SocMlModelsPanel health={mlHealth} error={mlHealthError} />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

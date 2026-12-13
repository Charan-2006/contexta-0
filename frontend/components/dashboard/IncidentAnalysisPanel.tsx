"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  agentsApi,
  isPersistedIncidentId,
  type AgentResult,
  type ConsensusReport,
} from "@/lib/api";
import { ApiError } from "@/lib/api/client";
import { errorText } from "@/lib/errors";
import { parseApiDate } from "@/lib/time";

type AgentKey = "analyst" | "intel" | "forensics" | "business" | "response";

interface IncidentAnalysisPanelProps {
  incidentId: string;
}

/** What the panel renders for one agent, from either a real run or the demo discussion. */
interface AgentView {
  summary: string;
  confidence: number | null; // 0-1, null for demo text
  generatedBy: string | null;
  status: string;
  findings: string[];
  recommendations: string[];
}

interface PanelState {
  mode: "orchestrator" | "demo";
  runId: string | null;
  createdAt: string | null;
  generatedBy: string | null;
  agents: Partial<Record<AgentKey, AgentView>>;
  consensus: ConsensusReport | null;
}

const AGENTS: { key: AgentKey; label: string }[] = [
  { key: "analyst", label: "Analyst Agent" },
  { key: "intel", label: "Intel Agent" },
  { key: "forensics", label: "Forensics Agent" },
  { key: "business", label: "Business Agent" },
  { key: "response", label: "Response Agent" },
];

const isAgentKey = (value: string): value is AgentKey =>
  AGENTS.some((a) => a.key === value);

const C = {
  surface: "#0B1224",
  card: "#121A33",
  border: "rgba(99,102,241,0.25)",
  border2: "rgba(99,102,241,0.35)",
  text: "#E6EDF8",
  muted: "#9FB2D4",
  dim: "#7F93B8",
  accent: "#22D3EE",
  purple: "#A78BFA",
  red: "#EF4444",
  orange: "#F97316",
  yellow: "#EAB308",
  green: "#22C55E",
} as const;

const MONO = "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace";

const SEVERITY_COLOR: Record<string, string> = {
  critical: C.red,
  high: C.orange,
  medium: C.yellow,
  low: C.green,
};

const toText = (item: unknown): string => {
  if (typeof item === "string") return item;
  if (item && typeof item === "object") {
    const o = item as Record<string, unknown>;
    for (const k of ["action", "recommendation", "finding", "description", "name", "summary"]) {
      if (typeof o[k] === "string" && (o[k] as string).trim()) return o[k] as string;
    }
    return JSON.stringify(o);
  }
  return item == null ? "" : String(item);
};

const pct = (fraction: number | null | undefined) =>
  typeof fraction === "number" ? `${Math.round(fraction * 100)}%` : "—";

/** Normalise one agent result (live POST or persisted GET — same shape) for display. */
function toAgentView(result: AgentResult): AgentView {
  const analysis = (result.analysis || {}) as Record<string, unknown>;
  const findings = Array.isArray(analysis.key_findings) ? analysis.key_findings.map(toText) : [];
  const recSource =
    Array.isArray(result.recommendations) && result.recommendations.length > 0
      ? result.recommendations
      : Array.isArray(analysis.recommendations)
      ? (analysis.recommendations as unknown[])
      : [];
  return {
    summary: result.summary || (typeof analysis.summary === "string" ? analysis.summary : "") || "",
    confidence: typeof result.confidence === "number" ? result.confidence : null,
    generatedBy: result.generated_by || null,
    status: result.status || "success",
    findings: findings.filter(Boolean).slice(0, 4),
    recommendations: recSource.map(toText).filter(Boolean).slice(0, 4),
  };
}

function fromAgentResults(results: Record<string, AgentResult> | undefined) {
  const agents: Partial<Record<AgentKey, AgentView>> = {};
  Object.entries(results || {}).forEach(([key, value]) => {
    if (isAgentKey(key) && value) agents[key] = toAgentView(value);
  });
  return agents;
}

export const IncidentAnalysisPanel: React.FC<IncidentAnalysisPanelProps> = ({ incidentId }) => {
  const persisted = isPersistedIncidentId(incidentId);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<PanelState | null>(null);
  const [openSections, setOpenSections] = useState<Record<AgentKey, boolean>>({
    analyst: true,
    intel: false,
    forensics: false,
    business: false,
    response: false,
  });

  const toggleSection = (key: AgentKey) =>
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));

  // Load the most recent persisted analysis whenever a real incident is selected.
  const loadHistory = useCallback(async () => {
    if (!persisted) return;
    setIsLoadingHistory(true);
    try {
      const data = await agentsApi.getAnalyses(incidentId.trim(), 1);
      const latest = data.latest;
      setState(
        latest
          ? {
              mode: "orchestrator",
              runId: latest.run_id,
              createdAt: latest.created_at,
              generatedBy: latest.generated_by,
              agents: fromAgentResults(latest.agent_results),
              consensus: latest.consensus_report,
            }
          : null
      );
    } catch (err) {
      // 404 = incident not found; anything else is surfaced but non-fatal.
      if (!(err instanceof ApiError && err.status === 404)) {
        setError(errorText(err, "Previous analyses could not be loaded"));
      }
    } finally {
      setIsLoadingHistory(false);
    }
  }, [incidentId, persisted]);

  useEffect(() => {
    setState(null);
    setError(null);
    loadHistory();
  }, [loadHistory]);

  const handleRunAnalysis = async () => {
    if (!incidentId) return;
    setIsLoading(true);
    setError(null);
    try {
      if (persisted) {
        // Real 5-agent orchestrator; the run is persisted server-side.
        const res = await agentsApi.analyze(incidentId.trim());
        setState({
          mode: "orchestrator",
          runId: res.analysis_run_id || null,
          createdAt: res.analysis_timestamp || new Date().toISOString(),
          generatedBy: res.generated_by,
          agents: fromAgentResults(res.agent_results),
          consensus: res.consensus_report,
        });
      } else {
        // No persisted incident: scripted demo discussion only.
        const res = await agentsApi.analyzeDemo(incidentId);
        const byAgent: Record<AgentKey, string[]> = {
          analyst: [], intel: [], forensics: [], business: [], response: [],
        };
        (res.discussion || []).forEach((item) => {
          const key = String(item.agent || "").toLowerCase();
          if (isAgentKey(key) && item.message) byAgent[key].push(item.message);
        });
        const agents: Partial<Record<AgentKey, AgentView>> = {};
        (Object.keys(byAgent) as AgentKey[]).forEach((k) => {
          if (byAgent[k].length) {
            agents[k] = {
              summary: byAgent[k].join("\n\n"),
              confidence: null,
              generatedBy: res.generated_by,
              status: "success",
              findings: [],
              recommendations: [],
            };
          }
        });
        setState({ mode: "demo", runId: null, createdAt: null, generatedBy: res.generated_by, agents, consensus: null });
      }
    } catch (err) {
      setError(errorText(err, "Analysis could not be run"));
    } finally {
      setIsLoading(false);
    }
  };

  const consensus = state?.consensus;
  const sevColor = consensus ? SEVERITY_COLOR[consensus.consensus_severity] || C.yellow : C.yellow;

  return (
    <div
      className="ctx-card-hover"
      style={{
        background: C.card,
        border: `1px solid ${C.border}`,
        borderRadius: 10,
        padding: 16,
        boxShadow: "0 0 18px rgba(34,211,238,0.10)",
        color: C.text,
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ color: C.text, fontSize: 13, fontWeight: 700, letterSpacing: 1 }}>
            INCIDENT AI ANALYSIS
          </div>
          <div style={{ color: C.muted, fontSize: 11, marginTop: 6, lineHeight: 1.4 }}>
            {persisted
              ? "Runs the 5-agent orchestrator on this incident and stores the result."
              : "No persisted incident selected — runs the scripted demo discussion."}
          </div>
          <div style={{ color: C.dim, fontSize: 10, marginTop: 8, fontFamily: MONO }}>
            incidentId: {incidentId || "—"} {persisted ? "" : "(demo)"}
          </div>
        </div>

        <button
          type="button"
          onClick={handleRunAnalysis}
          disabled={isLoading || !incidentId}
          style={{
            background: isLoading || !incidentId ? "rgba(127,147,184,0.25)" : `${C.accent}22`,
            border: `1px solid ${isLoading || !incidentId ? C.border2 : `${C.accent}55`}`,
            borderRadius: 6,
            color: isLoading || !incidentId ? C.dim : C.accent,
            padding: "8px 12px",
            fontSize: 11,
            cursor: isLoading || !incidentId ? "not-allowed" : "pointer",
            fontFamily: MONO,
            letterSpacing: 1,
            whiteSpace: "nowrap",
          }}
        >
          {isLoading ? "RUNNING..." : state?.mode === "orchestrator" ? "RE-RUN ANALYSIS" : "RUN AI ANALYSIS"}
        </button>
      </div>

      <div style={{ marginTop: 12 }}>
        {isLoading && <div style={{ color: C.muted, fontSize: 11 }}>Agents are thinking...</div>}
        {isLoadingHistory && !isLoading && (
          <div style={{ color: C.dim, fontSize: 11 }}>Loading previous analyses...</div>
        )}
        {error && <div style={{ color: C.red, fontSize: 11 }}>{error}</div>}
        {state && (
          <div style={{ color: C.dim, fontSize: 10, fontFamily: MONO }}>
            {state.mode === "orchestrator" ? "5-agent orchestrator" : "demo discussion"} ·{" "}
            generated by <span style={{ color: state.generatedBy === "gemini" ? C.green : C.yellow }}>
              {state.generatedBy || "unknown"}
            </span>
            {state.createdAt ? ` · ${parseApiDate(state.createdAt)?.toLocaleString() || ""}` : ""}
          </div>
        )}
      </div>

      {consensus && (
        <div
          style={{
            marginTop: 12,
            background: C.surface,
            border: `1px solid ${sevColor}55`,
            borderRadius: 10,
            padding: 12,
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "baseline", fontFamily: MONO, fontSize: 11 }}>
            <span style={{ color: C.muted, letterSpacing: 2, fontWeight: 700, fontSize: 10 }}>CONSENSUS</span>
            <span style={{ color: sevColor, fontWeight: 700 }}>{consensus.consensus_severity.toUpperCase()}</span>
            <span style={{ color: C.muted }}>threat: <span style={{ color: C.text }}>{consensus.threat_level}</span></span>
            <span style={{ color: C.muted }}>confidence: <span style={{ color: C.text }}>{pct(consensus.confidence_score)}</span></span>
            <span style={{ color: C.muted }}>
              agents: <span style={{ color: C.text }}>{consensus.agents_reporting}/{consensus.total_agents}</span>
            </span>
            {consensus.escalation_required && <span style={{ color: C.red }}>ESCALATE</span>}
          </div>

          {consensus.executive_summary && (
            <div style={{ color: C.muted, fontSize: 11, lineHeight: 1.55, marginTop: 8 }}>
              {consensus.executive_summary}
            </div>
          )}

          {consensus.key_findings?.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div style={{ color: C.dim, fontSize: 10, letterSpacing: 2, fontWeight: 700 }}>KEY FINDINGS</div>
              <ul style={{ margin: "6px 0 0", paddingLeft: 16, color: C.muted, fontSize: 11, lineHeight: 1.5 }}>
                {consensus.key_findings.slice(0, 6).map((f, i) => (
                  <li key={i}>
                    <span style={{ color: C.purple, fontFamily: MONO }}>[{f.source}]</span> {f.finding}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {consensus.prioritized_recommendations?.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div style={{ color: C.dim, fontSize: 10, letterSpacing: 2, fontWeight: 700 }}>PRIORITIZED ACTIONS</div>
              <ol style={{ margin: "6px 0 0", paddingLeft: 18, color: C.muted, fontSize: 11, lineHeight: 1.5 }}>
                {consensus.prioritized_recommendations.slice(0, 6).map((r) => (
                  <li key={r.priority}>
                    {r.recommendation} <span style={{ color: C.dim, fontFamily: MONO }}>({r.source})</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}

      <div style={{ marginTop: 14, borderTop: `1px solid ${C.border}`, paddingTop: 12 }}>
        <div style={{ color: C.muted, fontSize: 10, letterSpacing: 2, fontWeight: 700, marginBottom: 8 }}>
          AGENT RESULTS
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {AGENTS.map(({ key, label }) => {
            const view = state?.agents[key];
            const isOpen = openSections[key];
            const failed = view?.status === "error";

            return (
              <div
                key={key}
                style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, overflow: "hidden" }}
              >
                <button
                  type="button"
                  onClick={() => toggleSection(key)}
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    padding: "10px 12px",
                    background: "transparent",
                    border: "none",
                    color: C.text,
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <span style={{ fontSize: 12, fontWeight: 600 }}>{label}</span>
                  <span style={{ display: "flex", gap: 10, alignItems: "center", fontFamily: MONO, fontSize: 10 }}>
                    {view && view.confidence !== null && <span style={{ color: C.muted }}>{pct(view.confidence)}</span>}
                    {view && <span style={{ color: failed ? C.red : C.green }}>{failed ? "ERROR" : "OK"}</span>}
                    <span style={{ color: isOpen ? C.accent : C.muted, fontSize: 14 }}>{isOpen ? "▾" : "▸"}</span>
                  </span>
                </button>

                {isOpen && (
                  <div
                    style={{
                      borderTop: `1px solid ${C.border}`,
                      padding: "10px 12px",
                      color: C.muted,
                      fontSize: 11,
                      lineHeight: 1.55,
                      whiteSpace: "pre-wrap",
                    }}
                  >
                    {!view && "No output available for this agent yet."}
                    {view && (
                      <>
                        <div>{view.summary || "No summary returned."}</div>
                        {view.findings.length > 0 && (
                          <ul style={{ margin: "8px 0 0", paddingLeft: 16 }}>
                            {view.findings.map((f, i) => <li key={i}>{f}</li>)}
                          </ul>
                        )}
                        {view.recommendations.length > 0 && (
                          <div style={{ marginTop: 8 }}>
                            <span style={{ color: C.dim, fontSize: 10, letterSpacing: 1 }}>RECOMMENDS: </span>
                            {view.recommendations.join(" · ")}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div style={{ marginTop: 10, color: C.dim, fontSize: 10 }}>
          Endpoint:{" "}
          <span style={{ color: C.purple, fontFamily: MONO }}>
            {persisted
              ? `POST /api/agents/analyze/${incidentId.trim()} · GET /api/agents/analyses/${incidentId.trim()}`
              : "POST /api/agents/analyze/demo"}
          </span>
          {state?.runId && <span style={{ fontFamily: MONO }}> · run {state.runId.slice(0, 8)}</span>}
        </div>
      </div>
    </div>
  );
};

export default IncidentAnalysisPanel;

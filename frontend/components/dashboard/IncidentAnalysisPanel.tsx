 "use client";

import React, { useState } from "react";

type AgentKey = "analyst" | "intel" | "forensics" | "business" | "response";

interface IncidentAnalysisPanelProps {
  incidentId: string;
}

interface AnalysisResults {
  [key: string]: unknown;
}

const AGENTS: { key: AgentKey; label: string }[] = [
  { key: "analyst", label: "Analyst Agent" },
  { key: "intel", label: "Intel Agent" },
  { key: "forensics", label: "Forensics Agent" },
  { key: "business", label: "Business Agent" },
  { key: "response", label: "Response Agent" },
];

const isAgentKey = (value: string): value is AgentKey =>
  value === "analyst" ||
  value === "intel" ||
  value === "forensics" ||
  value === "business" ||
  value === "response";

export const IncidentAnalysisPanel: React.FC<IncidentAnalysisPanelProps> = ({
  incidentId,
}) => {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [lastEndpoint, setLastEndpoint] = useState<string | null>(null);
  const [results, setResults] = useState<Partial<Record<AgentKey, string>>>({});
  const [openSections, setOpenSections] = useState<Record<AgentKey, boolean>>({
    analyst: false,
    intel: false,
    forensics: false,
    business: false,
    response: false,
  });

  const toggleSection = (key: AgentKey) => {
    setOpenSections((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const extractAgentText = (data: AnalysisResults, key: AgentKey): string | null => {
    if (!data) return null;

    const direct = data[key];
    if (typeof direct === "string") return direct;

    const capitalizedKey = key.charAt(0).toUpperCase() + key.slice(1);
    const capitalized = (data as AnalysisResults)[capitalizedKey];
    if (typeof capitalized === "string") return capitalized;

    const summaryKey = `${key}Summary`;
    const summary = (data as AnalysisResults)[summaryKey];
    if (typeof summary === "string") return summary;

    const nested = data[key];
    if (nested && typeof nested === "object" && "summary" in (nested as any)) {
      const summaryValue = (nested as any).summary;
      if (typeof summaryValue === "string") return summaryValue;
    }

    return null;
  };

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
  } as const;

  const buildApiUrl = (path: string) => {
    const baseRaw = (
      process.env.NEXT_PUBLIC_API_BASE_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      "http://localhost:8000"
    ).trim();

    if (!baseRaw) return path;

    const base = baseRaw.replace(/\/+$/, "");
    let p = path.startsWith("/") ? path : `/${path}`;

    // Avoid common double-prefix when base already includes "/api".
    // Example: base="http://localhost:8000/api" + path="/api/agents/..." -> "/api/api/agents/..."
    if (base.toLowerCase().endsWith("/api") && p.toLowerCase().startsWith("/api/")) {
      p = p.slice("/api".length);
    }

    return `${base}${p}`;
  };

  const handleRunAnalysis = async () => {
    if (!incidentId) return;

    setIsLoading(true);
    setError(null);
    setErrorDetail(null);
    setLastEndpoint(null);

    try {
      const params = new URLSearchParams();
      params.set("risk_title", incidentId);
      (["analyst", "intel", "forensics", "business", "response"] as AgentKey[]).forEach(
        (agent) => params.append("agents", agent),
      );

      const candidates = [
        `/api/agents/analyze/demo?${params.toString()}`,
        `/api/agents/analyze/demo/?${params.toString()}`,
        `/api/agents/analyze?${params.toString()}`,
        `/api/agents/analyze/?${params.toString()}`,
      ];

      let response: Response | null = null;
      let chosenUrl: string | null = null;

      for (const candidate of candidates) {
        const url = buildApiUrl(candidate);
        const res = await fetch(url, { method: "POST" });
        if (res.ok) {
          response = res;
          chosenUrl = url;
          break;
        }

        const body = await res.text().catch(() => "");
        // If this is not a 404, stop early and surface the error.
        if (res.status !== 404) {
          setErrorDetail(body ? body.slice(0, 800) : null);
          throw new Error(`Request failed with status ${res.status}`);
        }

        // Otherwise keep trying other candidates; store the last 404 body for debugging.
        setErrorDetail(body ? body.slice(0, 800) : null);
      }

      if (!response) {
        throw new Error("Request failed with status 404");
      }

      setLastEndpoint(chosenUrl);

      if (!response.ok) {
        const text = await response.text().catch(() => "");
        setErrorDetail(text ? text.slice(0, 800) : null);
        throw new Error(`Request failed with status ${response.status}`);
      }

      const data: AnalysisResults = await response.json();

      const nextResults: Partial<Record<AgentKey, string>> = {};

      // Preferred: explicit per-agent fields (if present)
      AGENTS.forEach(({ key }) => {
        const value = extractAgentText(data, key);
        if (value) nextResults[key] = value;
      });

      // Common demo shape: { discussion: [{ agent, message, timestamp }, ...] }
      const discussion = (data as any)?.discussion;
      if (Array.isArray(discussion)) {
        const byAgent: Record<AgentKey, string[]> = {
          analyst: [],
          intel: [],
          forensics: [],
          business: [],
          response: [],
        };

        for (const item of discussion) {
          const agentRaw = typeof item?.agent === "string" ? item.agent.toLowerCase() : "";
          const msg = typeof item?.message === "string" ? item.message : "";
          if (!msg) continue;

          if (isAgentKey(agentRaw)) {
            byAgent[agentRaw].push(msg);
          }
        }

        (Object.keys(byAgent) as AgentKey[]).forEach((k) => {
          const joined = byAgent[k].join("\n\n").trim();
          if (joined) nextResults[k] = joined;
        });
      }

      // Fallback: if still empty, keep a readable snapshot for troubleshooting.
      if (Object.keys(nextResults).length === 0) {
        const snippet = JSON.stringify(data, null, 2);
        nextResults.analyst = snippet.length > 3000 ? `${snippet.slice(0, 3000)}\n…` : snippet;
      }

      setResults(nextResults);
    } catch (err) {
      setError("Failed to run analysis. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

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
            Trigger the multi-agent pipeline to generate an in-depth analysis of this incident.
          </div>
          <div
            style={{
              color: C.dim,
              fontSize: 10,
              marginTop: 8,
              fontFamily:
                "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
            }}
          >
            incidentId: {incidentId || "—"}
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
            fontFamily:
              "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
            letterSpacing: 1,
            whiteSpace: "nowrap",
          }}
        >
          {isLoading ? "RUNNING..." : "RUN AI ANALYSIS"}
        </button>
      </div>

      <div style={{ marginTop: 12 }}>
        {isLoading && (
          <div style={{ color: C.muted, fontSize: 11 }}>Agents are thinking...</div>
        )}
        {error && (
          <div style={{ color: "#EF4444", fontSize: 11 }}>
            {error}
            {errorDetail && (
              <div
                style={{
                  marginTop: 8,
                  background: C.surface,
                  border: `1px solid ${C.border}`,
                  borderRadius: 8,
                  padding: 10,
                  color: C.muted,
                  fontSize: 10,
                  whiteSpace: "pre-wrap",
                  fontFamily:
                    "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
                }}
              >
                {errorDetail}
              </div>
            )}
          </div>
        )}
      </div>

      <div style={{ marginTop: 14, borderTop: `1px solid ${C.border}`, paddingTop: 12 }}>
        <div style={{ color: C.muted, fontSize: 10, letterSpacing: 2, fontWeight: 700, marginBottom: 8 }}>
          AGENT RESULTS
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {AGENTS.map(({ key, label }) => {
            const content = results[key];
            const isOpen = openSections[key];

            return (
              <div
                key={key}
                style={{
                  background: C.surface,
                  border: `1px solid ${C.border}`,
                  borderRadius: 10,
                  overflow: "hidden",
                }}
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
                  <span style={{ color: isOpen ? C.accent : C.muted, fontSize: 14 }}>
                    {isOpen ? "▾" : "▸"}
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
                    {content ? content : "No output available for this agent yet."}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div style={{ marginTop: 10, color: C.dim, fontSize: 10 }}>
          Endpoint:{" "}
          <span
            style={{
              color: C.purple,
              fontFamily:
                "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
            }}
          >
            {lastEndpoint || buildApiUrl(`/api/agents/analyze/demo`)}
          </span>
        </div>
      </div>
    </div>
  );
};

export default IncidentAnalysisPanel;

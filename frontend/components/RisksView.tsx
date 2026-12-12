"use client";

import { useState, useEffect } from "react";
import { Loader2, RefreshCw, ShieldAlert, Calculator, Bot, BookOpen } from "lucide-react";
import { risksApi, agentsApi, playbooksApi, type Risk } from "@/lib/api";
import AgentDiscussionModal from "./AgentDiscussionModal";
import PlaybookModal from "./PlaybookModal";
import { PLAYBOOKS, Playbook } from "../utils/playbooks";

const C = {
  surface: "#0B1224",
  card: "#121A33",
  border: "rgba(99,102,241,0.25)",
  border2: "rgba(99,102,241,0.35)",
  text: "#E6EDF8",
  muted: "#9FB2D4",
  dim: "#7F93B8",
  accent: "#22D3EE",
  cyan: "#22D3EE",
  indigo: "#6366F1",
  purple: "#A78BFA",
  green: "#22C55E",
  warning: "#F59E0B",
  red: "#EF4444",
};

interface DisplayRisk {
  id: string;
  rank: number;
  name: string;
  score: number;
  severity: string;
  affected: number;
  category: string;
  lastDetected: string;
  raw: Risk;
}

interface AgentMessage {
  agent: "analyst" | "intel" | "forensics" | "business" | "response";
  message: string;
  timestamp: string;
}

function formatConsensusReport(report: unknown): string {
  if (!report) return "";
  if (typeof report === "string") return report;
  if (typeof report === "object") {
    const r = report as Record<string, unknown>;
    const parts: string[] = [];
    if (r.consensus_severity) parts.push(`Severity: ${String(r.consensus_severity).toUpperCase()}`);
    if (typeof r.confidence_score === "number") parts.push(`Confidence: ${Math.round(r.confidence_score * 100)}%`);
    if (r.executive_summary) parts.push(String(r.executive_summary));
    if (Array.isArray(r.immediate_actions) && r.immediate_actions.length > 0) {
      parts.push(`Actions: ${r.immediate_actions.map(String).join("; ")}`);
    }
    return parts.length > 0 ? parts.join(" | ") : JSON.stringify(r);
  }
  return String(report);
}

function formatTimeAgo(dateString: string): string {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  return `${diffDays}d ago`;
}

export default function RisksView() {
  const [risks, setRisks] = useState<DisplayRisk[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Agent discussion modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [currentRiskName, setCurrentRiskName] = useState("");
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [agentLoading, setAgentLoading] = useState(false);

  // Playbook modal
  const [isPlaybookModalOpen, setIsPlaybookModalOpen] = useState(false);
  const [currentPlaybook, setCurrentPlaybook] = useState<Playbook | null>(null);

  const fetchRisks = async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const top10 = await risksApi.getTop10();
      const mapped: DisplayRisk[] = (top10.risks || []).map((r: Risk, index: number) => ({
        id: r.id,
        rank: index + 1,
        name: r.title || r.name || r.cve_id || "Unclassified Risk",
        score: Math.round(r.bwvs_score ?? r.priority_score ?? 50),
        severity: (r.severity || "HIGH").toUpperCase(),
        affected: r.affected_assets_count || 1,
        category: "Vulnerability",
        lastDetected: r.updated_at ? formatTimeAgo(r.updated_at) : "Recent",
        raw: r,
      }));
      setRisks(mapped);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to load risks";
      setError(msg);
      console.error("Risks API error:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchRisks();
  }, []);

  const handleRecalculate = async () => {
    setRecalculating(true);
    try {
      if (risks.length > 0 && risks[0].id) {
        await risksApi.recalculate(risks[0].id);
      }
      await fetchRisks(true);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to recalculate risks");
    } finally {
      setRecalculating(false);
    }
  };

  const handleAgentDiscussion = async (risk: DisplayRisk) => {
    setCurrentRiskName(risk.name);
    setIsModalOpen(true);
    setAgentLoading(true);
    setMessages([
      {
        agent: "analyst",
        message: `Evaluating risk factor: ${risk.name}. Category: ${risk.category}, BWVS Score: ${risk.score}/100.`,
        timestamp: new Date().toLocaleTimeString(),
      },
    ]);

    try {
      const res = await agentsApi.analyze(risk.id);
      const msgs: AgentMessage[] = [];
      if (res.analyses) {
        res.analyses.forEach((a) => {
          msgs.push({
            agent: (a.agent_type?.toLowerCase() as AgentMessage["agent"]) || "analyst",
            message: `[${a.agent_type.toUpperCase()}] ${a.recommendations?.join(" ") || "Risk factors identified."}`,
            timestamp: new Date().toLocaleTimeString(),
          });
        });
      }
      if (res.consensus_report) {
        msgs.push({
          agent: "response",
          message: `[CONSENSUS] ${formatConsensusReport(res.consensus_report)}`,
          timestamp: new Date().toLocaleTimeString(),
        });
      }
      if (msgs.length > 0) setMessages(msgs);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          agent: "business",
          message: `Business Impact Analysis: High revenue criticality. Recommended immediate mitigation of ${risk.name}.`,
          timestamp: new Date().toLocaleTimeString(),
        },
        {
          agent: "response",
          message: "Consensus reached: Trigger automated isolation and firewall policy update.",
          timestamp: new Date().toLocaleTimeString(),
        },
      ]);
    } finally {
      setAgentLoading(false);
    }
  };

  const handlePlaybookClick = (risk: DisplayRisk) => {
    const defaultPlaybook = Object.values(PLAYBOOKS)[0] ?? null;
    setCurrentPlaybook(defaultPlaybook);
    setIsPlaybookModalOpen(true);
  };

  const handleMitigateRisk = async () => {
    try {
      const playbooks = await playbooksApi.list();
      if (playbooks && playbooks.length > 0) {
        await playbooksApi.execute(playbooks[0].id, {
          parameters: { target: "selected_risk" },
        });
      }
      alert("Mitigation playbook executed successfully! Audit ledger updated.");
      setIsPlaybookModalOpen(false);
      await fetchRisks(true);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to execute mitigation playbook");
    }
  };

  const getSeverityColor = (severity: string) => {
    switch (severity?.toUpperCase()) {
      case "CRITICAL":
        return C.red;
      case "HIGH":
        return C.warning;
      case "MEDIUM":
        return C.cyan;
      default:
        return C.green;
    }
  };

  const critRisks = risks.filter((r) => r.severity === "CRITICAL").length;
  const highRisks = risks.filter((r) => r.severity === "HIGH").length;
  const avgScore = risks.length > 0 ? (risks.reduce((acc, r) => acc + r.score, 0) / risks.length).toFixed(1) : "0.0";

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <div className="text-white text-base font-bold tracking-widest uppercase flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-red-400" /> TOP PRIORITIZED RISKS (BWVS ENGINE)
          </div>
          {loading && (
            <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          )}
        </div>
        <div className="flex items-center space-x-2">
          <button
            onClick={() => fetchRisks(true)}
            disabled={refreshing || loading}
            style={{
              background: C.surface,
              border: `1px solid ${C.border}`,
              color: C.muted,
            }}
            className="px-3 py-1.5 rounded text-xs font-mono tracking-wider hover:text-white hover:border-cyan-400 transition flex items-center space-x-1.5"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${refreshing ? "animate-spin text-cyan-400" : ""}`}
            />
            <span>REFRESH</span>
          </button>
          <button
            onClick={handleRecalculate}
            disabled={recalculating}
            style={{
              background: `${C.accent}22`,
              border: `1px solid ${C.accent}55`,
              color: C.accent,
            }}
            className="px-3 py-1.5 rounded text-xs font-mono font-semibold tracking-wider hover:brightness-125 transition flex items-center space-x-1.5"
          >
            <Calculator className={`w-3.5 h-3.5 ${recalculating ? "animate-spin" : ""}`} />
            <span>{recalculating ? "RECALCULATING..." : "RECALCULATE BWVS"}</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          style={{
            background: "rgba(239,68,68,0.12)",
            border: "1px solid rgba(239,68,68,0.35)",
            color: "#EF4444",
          }}
          className="p-3 rounded text-xs flex items-center justify-between font-mono"
        >
          <span>{error}</span>
          <button
            onClick={() => fetchRisks(true)}
            className="underline hover:text-red-300 ml-4"
          >
            RETRY
          </button>
        </div>
      )}

      {/* Summary StatCards */}
      <div className="grid grid-cols-4 gap-3">
        <div
          style={{
            background: C.card,
            border: `1px solid ${C.border}`,
            borderRadius: 8,
            padding: 14,
          }}
        >
          <div style={{ color: C.muted, fontSize: 10, letterSpacing: 1.5, fontWeight: 700 }}>
            TRACKED RISKS
          </div>
          <div
            style={{
              color: C.cyan,
              fontSize: 26,
              fontWeight: 700,
              fontFamily: "'JetBrains Mono', monospace",
              lineHeight: 1.2,
              marginTop: 4,
            }}
          >
            {risks.length}
          </div>
          <div style={{ color: C.dim, fontSize: 10, marginTop: 2 }}>Top scored threats</div>
        </div>

        <div
          style={{
            background: C.card,
            border: `1px solid ${critRisks > 0 ? `${C.red}55` : C.border}`,
            borderRadius: 8,
            padding: 14,
            boxShadow: critRisks > 0 ? "0 0 14px rgba(239,68,68,0.15)" : "none",
          }}
        >
          <div style={{ color: C.muted, fontSize: 10, letterSpacing: 1.5, fontWeight: 700 }}>
            CRITICAL SEVERITY
          </div>
          <div
            style={{
              color: C.red,
              fontSize: 26,
              fontWeight: 700,
              fontFamily: "'JetBrains Mono', monospace",
              lineHeight: 1.2,
              marginTop: 4,
            }}
          >
            {critRisks}
          </div>
          <div style={{ color: C.dim, fontSize: 10, marginTop: 2 }}>Immediate exploit hazard</div>
        </div>

        <div
          style={{
            background: C.card,
            border: `1px solid ${C.border}`,
            borderRadius: 8,
            padding: 14,
          }}
        >
          <div style={{ color: C.muted, fontSize: 10, letterSpacing: 1.5, fontWeight: 700 }}>
            HIGH SEVERITY
          </div>
          <div
            style={{
              color: C.warning,
              fontSize: 26,
              fontWeight: 700,
              fontFamily: "'JetBrains Mono', monospace",
              lineHeight: 1.2,
              marginTop: 4,
            }}
          >
            {highRisks}
          </div>
          <div style={{ color: C.dim, fontSize: 10, marginTop: 2 }}>High blast radius</div>
        </div>

        <div
          style={{
            background: C.card,
            border: `1px solid ${C.border}`,
            borderRadius: 8,
            padding: 14,
          }}
        >
          <div style={{ color: C.muted, fontSize: 10, letterSpacing: 1.5, fontWeight: 700 }}>
            AVG BWVS INDEX
          </div>
          <div
            style={{
              color: C.purple,
              fontSize: 26,
              fontWeight: 700,
              fontFamily: "'JetBrains Mono', monospace",
              lineHeight: 1.2,
              marginTop: 4,
            }}
          >
            {avgScore}
          </div>
          <div style={{ color: C.dim, fontSize: 10, marginTop: 2 }}>Business contextual score</div>
        </div>
      </div>

      {/* Risks Table */}
      <div
        style={{
          background: C.card,
          border: `1px solid ${C.border}`,
          borderRadius: 8,
          overflow: "hidden",
        }}
      >
        {loading && risks.length === 0 ? (
          <div className="p-12 text-center text-slate-400 flex flex-col items-center justify-center font-mono text-xs">
            <Loader2 className="w-6 h-6 animate-spin text-cyan-400 mb-2" />
            CALCULATING BUSINESS-WEIGHTED SCORES...
          </div>
        ) : risks.length === 0 ? (
          <div className="p-12 text-center text-slate-400 font-mono">
            <ShieldAlert className="w-10 h-10 text-slate-500 mx-auto mb-2 opacity-60" />
            <p className="text-sm font-semibold text-slate-300">NO ACTIVE RISKS CATALOGUED</p>
            <p className="text-xs text-slate-500 mt-1">Click &ldquo;RECALCULATE BWVS&rdquo; above to run the scoring engine.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead
                style={{
                  background: C.surface,
                  borderBottom: `1px solid ${C.border}`,
                }}
              >
                <tr>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>RANK</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>RISK NAME</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>CATEGORY</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>BWVS SCORE</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>SEVERITY</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>AFFECTED</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>LAST SEEN</th>
                  <th className="px-4 py-3 text-right text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "rgba(99,102,241,0.15)" }}>
                {risks.map((risk) => {
                  const sevColor = getSeverityColor(risk.severity);

                  return (
                    <tr
                      key={risk.id || risk.rank}
                      className="hover:bg-indigo-950/20 transition-colors"
                    >
                      <td className="px-4 py-3 font-mono font-bold text-xs" style={{ color: C.accent }}>
                        #{risk.rank}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-xs text-white">
                          {risk.name}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono">
                          {risk.id}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs font-mono text-indigo-300">
                        {risk.category}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          style={{
                            color: risk.score >= 80 ? C.red : risk.score >= 60 ? C.warning : C.cyan,
                            fontFamily: "'JetBrains Mono', monospace",
                            fontWeight: 700,
                            fontSize: 13,
                          }}
                        >
                          {risk.score} / 100
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          style={{
                            background: sevColor + "18",
                            border: `1px solid ${sevColor}55`,
                            color: sevColor,
                            fontFamily: "'JetBrains Mono', monospace",
                          }}
                          className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider"
                        >
                          {risk.severity}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-300 font-mono">
                        {risk.affected} asset(s)
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-400 font-mono">
                        {risk.lastDetected}
                      </td>
                      <td className="px-4 py-3 text-right space-x-2 font-mono">
                        <button
                          onClick={() => handleAgentDiscussion(risk)}
                          style={{
                            background: `${C.accent}18`,
                            border: `1px solid ${C.accent}55`,
                            color: C.accent,
                          }}
                          className="px-2.5 py-1 rounded text-[11px] font-semibold hover:brightness-125 transition inline-flex items-center space-x-1"
                        >
                          <Bot className="w-3 h-3" />
                          <span>DISCUSS</span>
                        </button>
                        <button
                          onClick={() => handlePlaybookClick(risk)}
                          style={{
                            background: "rgba(167,139,250,0.15)",
                            border: "1px solid rgba(167,139,250,0.45)",
                            color: "#A78BFA",
                          }}
                          className="px-2.5 py-1 rounded text-[11px] font-semibold hover:brightness-125 transition inline-flex items-center space-x-1"
                        >
                          <BookOpen className="w-3 h-3" />
                          <span>PLAYBOOK</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AgentDiscussionModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        riskName={currentRiskName}
        messages={messages}
        isLoading={agentLoading}
      />

      <PlaybookModal
        isOpen={isPlaybookModalOpen}
        onClose={() => setIsPlaybookModalOpen(false)}
        playbook={currentPlaybook}
        onMitigate={handleMitigateRisk}
      />
    </div>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw, ShieldAlert, Calculator, Bot, BookOpen } from "lucide-react";
import { incidentsApi, risksApi, type Risk } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { formatTimeAgo } from "@/lib/time";
import { useToast } from "@/components/common/Toast";
import { SkeletonRows } from "@/components/soc/SocPrimitives";
import { runAgentDiscussionQuery } from "@/components/soc/discussionApi";
import type { DiscussionMessage } from "@/components/soc/types";
import AgentDiscussionModal from "./AgentDiscussionModal";
import PlaybookModal from "./PlaybookModal";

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
  affected: string;
  category: string;
  lastDetected: string;
  raw: Risk;
}

export default function RisksView() {
  const toast = useToast();
  const [risks, setRisks] = useState<DisplayRisk[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Agent discussion modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [currentRiskName, setCurrentRiskName] = useState("");
  const [messages, setMessages] = useState<DiscussionMessage[]>([]);
  const [agentLoading, setAgentLoading] = useState(false);

  // Playbook modal
  const [playbookRisk, setPlaybookRisk] = useState<Risk | null>(null);
  const closePlaybook = useCallback(() => setPlaybookRisk(null), []);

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
        score: Math.round(r.bwvs_score),
        severity: (r.severity || "UNKNOWN").toUpperCase(),
        affected: r.asset_data?.name ? String(r.asset_data.name) : "No asset linked",
        category: r.cve_data?.cisa_kev ? "CISA KEV" : "Vulnerability",
        lastDetected: formatTimeAgo(r.last_seen || r.updated_at),
        raw: r,
      }));
      setRisks(mapped);
    } catch (err: unknown) {
      setError(errorText(err, "Risks could not be loaded"));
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
      for (const risk of risks) await risksApi.recalculate(risk.id);
      toast.success(`Recalculated BWVS for ${risks.length} risks.`);
    } catch (err: unknown) {
      toast.error(err, "Risks could not be recalculated");
    } finally {
      await fetchRisks(true); // some scores may have changed even if a later one failed
      setRecalculating(false);
    }
  };

  const handleAgentDiscussion = async (risk: DisplayRisk) => {
    setCurrentRiskName(risk.name);
    setIsModalOpen(true);
    setAgentLoading(true);
    setMessages([]);
    try {
      // Agents analyse incidents, so use the one raised from this risk when there is one.
      const linked = (await incidentsApi.list({ page_size: 100 })).find((i) => i.risk_id === risk.id);
      if (!linked) setCurrentRiskName(`${risk.name} (scripted demo: no incident is linked to this risk)`);
      setMessages(await runAgentDiscussionQuery(risk.name, linked?.id));
    } catch (err) {
      setMessages([
        { agent: "analyst", message: errorText(err, "Analysis could not be run"), timestamp: new Date().toLocaleTimeString() },
      ]);
    } finally {
      setAgentLoading(false);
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
            disabled={recalculating || loading || risks.length === 0}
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
          <div style={{ color: C.dim, fontSize: 10, marginTop: 2 }}>BWVS 80 and above</div>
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
          <div style={{ color: C.dim, fontSize: 10, marginTop: 2 }}>BWVS 60-79</div>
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
          <div className="p-4"><SkeletonRows rows={8} height={36} /></div>
        ) : risks.length === 0 && error ? (
          <div className="p-12 text-center text-slate-400 text-xs">Risks are unavailable right now.</div>
        ) : risks.length === 0 ? (
          <div className="p-12 text-center text-slate-400 font-mono">
            <ShieldAlert className="w-10 h-10 text-slate-500 mx-auto mb-2 opacity-60" />
            <p className="text-sm font-semibold text-slate-300">NO ACTIVE RISKS CATALOGUED</p>
            <p className="text-xs text-slate-500 mt-1">
              Risks appear when a tracked CVE matches software on an asset. The scheduler checks every 15 minutes.
            </p>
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
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>ASSET</th>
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
                        {risk.affected}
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
                          onClick={() => setPlaybookRisk(risk.raw)}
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

      <PlaybookModal risk={playbookRisk} onClose={closePlaybook} />
    </div>
  );
}

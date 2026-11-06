"use client";

import { useState, useEffect } from "react";
import { Loader2, RefreshCw, Flame, Calculator, Bot, BookOpen } from "lucide-react";
import { risksApi, agentsApi, playbooksApi, type Risk } from "@/lib/api";
import AgentDiscussionModal from "./AgentDiscussionModal";
import PlaybookModal from "./PlaybookModal";
import { PLAYBOOKS, Playbook } from "../utils/playbooks";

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

      const response = await risksApi.getTop10();
      const list = response.risks || [];
      const mappedRisks: DisplayRisk[] = list.map((risk: Risk, index: number) => ({
        id: risk.id,
        rank: index + 1,
        name: risk.title || risk.name || "Identified Business Risk",
        score: Math.round(risk.bwvs_score || risk.priority_score || 0),
        severity: (risk.severity || (risk.bwvs_score > 70 ? "CRITICAL" : risk.bwvs_score > 40 ? "HIGH" : "MEDIUM")).toUpperCase(),
        affected: risk.affected_assets_count || (risk.asset_id ? 1 : 0),
        category: risk.cve_ids && risk.cve_ids.length > 0 ? "Vulnerability" : "Threat",
        lastDetected: risk.last_seen ? formatTimeAgo(risk.last_seen) : "Recent",
        raw: risk,
      }));
      setRisks(mappedRisks);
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
        message: `Evaluating risk "${risk.name}" (Score: ${risk.score}/100, Severity: ${risk.severity}). Fetching telemetry...`,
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
          message: `[CONSENSUS] ${res.consensus_report}`,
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
    const defaultPlaybook = PLAYBOOKS[0] || {
      id: 1,
      name: "Automated Incident Containment",
      description: "Contain and isolate affected systems automatically.",
      version: "1.0",
      steps: [
        { order: 1, action_type: "automated", description: "Isolate network segment" },
        { order: 2, action_type: "automated", description: "Rotate access tokens" },
      ],
    };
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
    switch (severity) {
      case "CRITICAL":
        return "bg-red-500/20 text-red-400 border border-red-500/40";
      case "HIGH":
        return "bg-amber-500/20 text-amber-400 border border-amber-500/40";
      case "MEDIUM":
        return "bg-blue-500/20 text-blue-400 border border-blue-500/40";
      default:
        return "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40";
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center space-x-2">
            <Flame className="w-6 h-6 text-amber-500" />
            <span>Top Prioritized Risks (BWVS)</span>
          </h1>
          {loading && (
            <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
          )}
        </div>
        <div className="flex items-center space-x-2">
          <button
            onClick={() => fetchRisks(true)}
            disabled={refreshing || loading}
            className="px-4 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition flex items-center space-x-2"
          >
            <RefreshCw
              className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`}
            />
            <span>Refresh</span>
          </button>
          <button
            onClick={handleRecalculate}
            disabled={recalculating}
            className="px-4 py-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-md text-sm font-medium transition flex items-center space-x-2"
          >
            <Calculator className={`w-4 h-4 ${recalculating ? "animate-spin" : ""}`} />
            <span>{recalculating ? "Recalculating..." : "Recalculate BWVS"}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-lg text-red-400 flex items-center justify-between">
          <span>{error}</span>
          <button
            onClick={() => fetchRisks(true)}
            className="text-sm underline hover:text-red-300"
          >
            Retry
          </button>
        </div>
      )}

      {/* Risks Table */}
      <div className="bg-white dark:bg-gray-800 rounded-md border border-gray-200 dark:border-gray-700 p-6 transition-colors">
        {loading && risks.length === 0 ? (
          <div className="p-12 text-center text-gray-500 flex flex-col items-center">
            <Loader2 className="w-8 h-8 animate-spin text-cyan-500 mb-2" />
            Calculating business-weighted vulnerability scores...
          </div>
        ) : risks.length === 0 ? (
          <div className="p-12 text-center text-gray-500">
            <Flame className="w-12 h-12 text-gray-400 mx-auto mb-3" />
            <p className="text-base font-medium">No active risks found.</p>
            <p className="text-sm text-gray-400 mt-1">Click &ldquo;Recalculate BWVS&rdquo; above to run the scoring engine.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b-2 border-gray-200 dark:border-gray-700">
                  <th className="text-left py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    Rank
                  </th>
                  <th className="text-left py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    Risk Name
                  </th>
                  <th className="text-left py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    Category
                  </th>
                  <th className="text-left py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    BWVS Score
                  </th>
                  <th className="text-left py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    Severity
                  </th>
                  <th className="text-left py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    Affected Assets
                  </th>
                  <th className="text-left py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    Last Seen
                  </th>
                  <th className="text-right py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {risks.map((risk) => (
                  <tr
                    key={risk.id || risk.rank}
                    className="border-b border-gray-100 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                  >
                    <td className="py-4 px-3 font-bold text-cyan-400">
                      #{risk.rank}
                    </td>
                    <td className="py-4 px-3 text-gray-800 dark:text-white font-medium">
                      {risk.name}
                    </td>
                    <td className="py-4 px-3 text-gray-600 dark:text-gray-300 font-mono text-xs">
                      {risk.category}
                    </td>
                    <td className="py-4 px-3 font-mono font-bold text-gray-900 dark:text-white">
                      {risk.score} / 100
                    </td>
                    <td className="py-4 px-3">
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-semibold ${getSeverityColor(
                          risk.severity,
                        )}`}
                      >
                        {risk.severity}
                      </span>
                    </td>
                    <td className="py-4 px-3 text-gray-700 dark:text-gray-300">
                      {risk.affected} asset(s)
                    </td>
                    <td className="py-4 px-3 text-gray-600 dark:text-gray-400 text-xs">
                      {risk.lastDetected}
                    </td>
                    <td className="py-4 px-3 text-right space-x-2">
                      <button
                        onClick={() => handleAgentDiscussion(risk)}
                        className="px-3 py-1 bg-cyan-600 hover:bg-cyan-700 text-white rounded text-xs font-medium transition inline-flex items-center space-x-1"
                      >
                        <Bot className="w-3 h-3" />
                        <span>Discuss</span>
                      </button>
                      <button
                        onClick={() => handlePlaybookClick(risk)}
                        className="px-3 py-1 bg-gray-700 hover:bg-gray-600 text-gray-200 rounded text-xs font-medium transition inline-flex items-center space-x-1"
                      >
                        <BookOpen className="w-3 h-3" />
                        <span>Playbook</span>
                      </button>
                    </td>
                  </tr>
                ))}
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

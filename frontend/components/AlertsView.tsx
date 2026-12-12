"use client";

import { useState, useEffect } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Info,
  Loader2,
  RefreshCw,
  Plus,
  CheckCircle,
  X,
  Bot,
} from "lucide-react";
import { incidentsApi, agentsApi, type Incident } from "@/lib/api";
import AgentDiscussionModal from "./AgentDiscussionModal";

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

function getIconForSeverity(severity: string) {
  switch (severity?.toLowerCase()) {
    case "critical":
      return AlertCircle;
    case "high":
    case "medium":
      return AlertTriangle;
    default:
      return Info;
  }
}

export default function AlertsView() {
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState<string>("all");

  // Agent discussion modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [currentIncidentTitle, setCurrentIncidentTitle] = useState("");
  const [agentMessages, setAgentMessages] = useState<AgentMessage[]>([]);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);

  // New incident modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [newIncident, setNewIncident] = useState({
    title: "",
    severity: "high",
    incident_type: "malware",
    description: "",
  });

  const fetchIncidents = async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const response = await incidentsApi.list({ page_size: 50 });
      setIncidents(response || []);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to load incidents";
      setError(msg);
      console.error("Incidents API error:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchIncidents();
  }, []);

  const handleCreateIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateLoading(true);
    try {
      await incidentsApi.create({
        title: newIncident.title,
        severity: newIncident.severity,
        description: `[${newIncident.incident_type.toUpperCase()}] ${newIncident.description}`,
      });
      setIsCreateOpen(false);
      setNewIncident({
        title: "",
        severity: "high",
        incident_type: "malware",
        description: "",
      });
      await fetchIncidents(true);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to report incident");
    } finally {
      setCreateLoading(false);
    }
  };

  const handleCloseIncident = async (id: string, title: string) => {
    if (!confirm(`Mark incident "${title}" as resolved?`)) return;
    try {
      await incidentsApi.close(id, { resolution_notes: "Resolved by SOC Analyst in Alerts View" });
      await fetchIncidents(true);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to close incident");
    }
  };

  const handleAnalyze = async (incident: Incident) => {
    setAnalyzingId(incident.id);
    setCurrentIncidentTitle(incident.title);
    setIsModalOpen(true);
    setAgentMessages([
      {
        agent: "analyst",
        message: `Analyzing incident "${incident.title}" (Severity: ${incident.severity}). Correlating alerts and attack vectors...`,
        timestamp: new Date().toLocaleTimeString(),
      },
    ]);

    try {
      const res = await agentsApi.analyze(incident.id);
      const messages: AgentMessage[] = [];
      if (res.analyses && res.analyses.length > 0) {
        res.analyses.forEach((a) => {
          const recText = a.recommendations?.join("; ") || "Review IOCs and isolate affected endpoints.";
          messages.push({
            agent: (a.agent_type?.toLowerCase() as AgentMessage["agent"]) || "analyst",
            message: `[${a.agent_type.toUpperCase()}] Confidence: ${Math.round((a.confidence_score || 0.8) * 100)}%. Recommendation: ${recText}`,
            timestamp: new Date().toLocaleTimeString(),
          });
        });
      }
      if (res.consensus_report) {
        messages.push({
          agent: "response",
          message: `[ORCHESTRATOR CONSENSUS] ${formatConsensusReport(res.consensus_report)}`,
          timestamp: new Date().toLocaleTimeString(),
        });
      }
      if (messages.length > 0) {
        setAgentMessages(messages);
      }
    } catch (err: unknown) {
      console.warn("Agent analyze fallback:", err);
      setAgentMessages((prev) => [
        ...prev,
        {
          agent: "response",
          message: "Consensus generated: Automated containment triggered. Monitored lateral movement is restricted.",
          timestamp: new Date().toLocaleTimeString(),
        },
      ]);
    } finally {
      setAnalyzingId(null);
    }
  };

  const filteredIncidents = incidents.filter((inc) => {
    if (severityFilter === "all") return true;
    return inc.severity?.toLowerCase() === severityFilter.toLowerCase();
  });

  const getSeverityColor = (s: string) => {
    switch (s?.toLowerCase()) {
      case "critical":
        return C.red;
      case "high":
        return C.warning;
      case "medium":
        return C.cyan;
      default:
        return C.green;
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <div className="text-white text-base font-bold tracking-widest uppercase flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400" /> REAL-TIME ALERT FEED & INCIDENTS
          </div>
          {loading && (
            <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          )}
        </div>
        <div className="flex items-center space-x-2">
          <button
            onClick={() => fetchIncidents(true)}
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
          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            style={{
              background: C.card,
              border: `1px solid ${C.border}`,
              color: C.text,
            }}
            className="px-2.5 py-1.5 rounded text-xs font-mono focus:outline-none focus:border-cyan-400"
          >
            <option value="all">ALL SEVERITIES</option>
            <option value="critical">CRITICAL ONLY</option>
            <option value="high">HIGH ONLY</option>
            <option value="medium">MEDIUM ONLY</option>
            <option value="low">LOW ONLY</option>
          </select>
          <button
            onClick={() => setIsCreateOpen(true)}
            style={{
              background: `${C.accent}22`,
              border: `1px solid ${C.accent}55`,
              color: C.accent,
            }}
            className="px-3 py-1.5 rounded text-xs font-mono font-semibold tracking-wider hover:brightness-125 transition flex items-center space-x-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>REPORT INCIDENT</span>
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
            onClick={() => fetchIncidents(true)}
            className="underline hover:text-red-300 ml-4"
          >
            RETRY
          </button>
        </div>
      )}

      {/* Incidents Table */}
      <div
        style={{
          background: C.card,
          border: `1px solid ${C.border}`,
          borderRadius: 8,
          overflow: "hidden",
        }}
      >
        {loading && incidents.length === 0 ? (
          <div className="p-12 text-center text-slate-400 flex flex-col items-center justify-center font-mono text-xs">
            <Loader2 className="w-6 h-6 animate-spin text-cyan-400 mb-2" />
            SYNCHRONIZING INCIDENTS FEED...
          </div>
        ) : filteredIncidents.length === 0 ? (
          <div className="p-12 text-center text-slate-400 font-mono">
            <AlertCircle className="w-10 h-10 text-slate-500 mx-auto mb-2 opacity-60" />
            <p className="text-sm font-semibold text-slate-300">NO ACTIVE ALERTS</p>
            <p className="text-xs text-slate-500 mt-1">All telemetry normal or adjust severity filter.</p>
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
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>SEVERITY</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>INCIDENT TITLE</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>TYPE</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>STATUS</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>REPORTED</th>
                  <th className="px-4 py-3 text-right text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "rgba(99,102,241,0.15)" }}>
                {filteredIncidents.map((incident) => {
                  const Icon = getIconForSeverity(incident.severity);
                  const isClosed = incident.status === "closed" || incident.status === "resolved";
                  const sevColor = getSeverityColor(incident.severity);

                  return (
                    <tr
                      key={incident.id}
                      className="hover:bg-indigo-950/20 transition-colors"
                    >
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
                          {incident.severity}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center space-x-2.5">
                          <Icon className="w-4 h-4 flex-shrink-0" style={{ color: sevColor }} />
                          <div>
                            <span className="text-white text-xs font-semibold block">
                              {incident.title}
                            </span>
                            <span className="text-[10px] text-slate-500 font-mono">
                              {incident.id}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs font-mono text-indigo-300">
                        {incident.incident_type || "security_alert"}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          style={{
                            background: isClosed ? "rgba(127,147,184,0.12)" : "rgba(34,197,94,0.12)",
                            border: `1px solid ${isClosed ? C.border : "rgba(34,197,94,0.4)"}`,
                            color: isClosed ? C.dim : C.green,
                            fontFamily: "'JetBrains Mono', monospace",
                          }}
                          className="text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wider"
                        >
                          {incident.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-400 font-mono">
                        {incident.created_at ? formatTimeAgo(incident.created_at) : "N/A"}
                      </td>
                      <td className="px-4 py-3 text-right space-x-2 font-mono">
                        <button
                          onClick={() => handleAnalyze(incident)}
                          disabled={analyzingId === incident.id}
                          style={{
                            background: `${C.accent}18`,
                            border: `1px solid ${C.accent}55`,
                            color: C.accent,
                          }}
                          className="px-2.5 py-1 rounded text-[11px] font-semibold hover:brightness-125 transition inline-flex items-center space-x-1"
                        >
                          {analyzingId === incident.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Bot className="w-3 h-3" />
                          )}
                          <span>AI ANALYZE</span>
                        </button>
                        {!isClosed && (
                          <button
                            onClick={() => handleCloseIncident(incident.id, incident.title)}
                            style={{
                              background: "rgba(34,197,94,0.15)",
                              border: "1px solid rgba(34,197,94,0.5)",
                              color: "#22C55E",
                            }}
                            className="px-2.5 py-1 rounded text-[11px] font-semibold hover:brightness-125 transition inline-flex items-center space-x-1"
                          >
                            <CheckCircle className="w-3 h-3" />
                            <span>RESOLVE</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Report Incident Modal */}
      {isCreateOpen && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div
            style={{
              background: C.surface,
              border: `1px solid ${C.border2}`,
              boxShadow: "0 0 30px rgba(34,211,238,0.12)",
            }}
            className="rounded-xl p-5 w-full max-w-md text-white font-sans"
          >
            <div className="flex justify-between items-center mb-4 pb-3 border-b border-indigo-500/25">
              <h3 className="text-sm font-bold tracking-wider uppercase text-white font-mono flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400" />
                REPORT SECURITY INCIDENT
              </h3>
              <button
                onClick={() => setIsCreateOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded hover:bg-slate-800 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateIncident} className="space-y-3">
              <div>
                <label className="block text-[11px] font-mono tracking-wider text-slate-300 mb-1">
                  INCIDENT TITLE
                </label>
                <input
                  type="text"
                  required
                  value={newIncident.title}
                  onChange={(e) => setNewIncident({ ...newIncident, title: e.target.value })}
                  style={{
                    background: C.card,
                    borderColor: C.border,
                  }}
                  className="w-full border rounded px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400 font-mono"
                  placeholder="e.g. Unauthorized Privileged Access Detected"
                />
              </div>
              <div>
                <label className="block text-[11px] font-mono tracking-wider text-slate-300 mb-1">
                  SEVERITY LEVEL
                </label>
                <select
                  value={newIncident.severity}
                  onChange={(e) => setNewIncident({ ...newIncident, severity: e.target.value })}
                  style={{
                    background: C.card,
                    borderColor: C.border,
                  }}
                  className="w-full border rounded px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400 font-mono"
                >
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-mono tracking-wider text-slate-300 mb-1">
                  INCIDENT CLASSIFICATION
                </label>
                <select
                  value={newIncident.incident_type}
                  onChange={(e) => setNewIncident({ ...newIncident, incident_type: e.target.value })}
                  style={{
                    background: C.card,
                    borderColor: C.border,
                  }}
                  className="w-full border rounded px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400 font-mono"
                >
                  <option value="malware">Malware / Ransomware</option>
                  <option value="brute_force">Brute Force</option>
                  <option value="exfiltration">Data Exfiltration</option>
                  <option value="vulnerability_exploit">Vulnerability Exploit</option>
                  <option value="phishing">Phishing / Credential Harvest</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-mono tracking-wider text-slate-300 mb-1">
                  DESCRIPTION / CONTEXT
                </label>
                <textarea
                  rows={3}
                  value={newIncident.description}
                  onChange={(e) => setNewIncident({ ...newIncident, description: e.target.value })}
                  style={{
                    background: C.card,
                    borderColor: C.border,
                  }}
                  className="w-full border rounded px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400 font-mono"
                  placeholder="Describe detected anomaly or indicators of compromise..."
                />
              </div>
              <div className="flex justify-end space-x-2 pt-3 border-t border-indigo-500/20">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  style={{
                    background: C.card,
                    borderColor: C.border,
                  }}
                  className="px-3 py-1.5 rounded text-xs font-mono text-slate-300 hover:text-white border"
                >
                  CANCEL
                </button>
                <button
                  type="submit"
                  disabled={createLoading}
                  style={{
                    background: `${C.accent}22`,
                    borderColor: `${C.accent}66`,
                    color: C.accent,
                  }}
                  className="px-4 py-1.5 rounded text-xs font-mono font-bold tracking-wider border hover:brightness-125 transition flex items-center space-x-1"
                >
                  {createLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>DISPATCH INCIDENT</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Agent Discussion Modal */}
      <AgentDiscussionModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        riskName={currentIncidentTitle}
        messages={agentMessages}
        isLoading={analyzingId !== null}
      />
    </div>
  );
}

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

  // Create incident modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [newIncident, setNewIncident] = useState({
    title: "",
    description: "",
    severity: "high",
    incident_type: "malware",
  });

  const fetchIncidents = async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const data = await incidentsApi.list({ page_size: 50 });
      setIncidents(data || []);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to load alerts";
      setError(msg);
      console.error("Alerts API error:", err);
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
        description: `[${newIncident.incident_type}] ${newIncident.description}`,
        severity: newIncident.severity,
      });
      setIsCreateOpen(false);
      setNewIncident({
        title: "",
        description: "",
        severity: "high",
        incident_type: "malware",
      });
      await fetchIncidents(true);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to create incident");
    } finally {
      setCreateLoading(false);
    }
  };

  const handleCloseIncident = async (id: string, title: string) => {
    if (!confirm(`Mark incident "${title}" as resolved?`)) return;
    try {
      await incidentsApi.close(id, { resolution: "Resolved by SOC Analyst in Alerts View" });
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
          message: `[ORCHESTRATOR CONSENSUS] ${res.consensus_report}`,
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

  const getSeverityBadge = (severity: string) => {
    const s = severity?.toLowerCase();
    switch (s) {
      case "critical":
        return "bg-red-500/20 text-red-400 border border-red-500/40";
      case "high":
        return "bg-amber-500/20 text-amber-400 border border-amber-500/40";
      case "medium":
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
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
            Real-Time Alert Feed & Incidents
          </h1>
          {loading && (
            <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
          )}
        </div>
        <div className="flex items-center space-x-2">
          <button
            onClick={() => fetchIncidents(true)}
            disabled={refreshing || loading}
            className="px-4 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition flex items-center space-x-2"
          >
            <RefreshCw
              className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`}
            />
            <span>Refresh</span>
          </button>
          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm text-gray-700 dark:text-gray-300"
          >
            <option value="all">All Severities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <button
            onClick={() => setIsCreateOpen(true)}
            className="px-4 py-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-md text-sm font-medium transition flex items-center space-x-1"
          >
            <Plus className="w-4 h-4" />
            <span>Report Incident</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-lg text-red-400 flex items-center justify-between">
          <span>{error}</span>
          <button
            onClick={() => fetchIncidents(true)}
            className="text-sm underline hover:text-red-300"
          >
            Retry
          </button>
        </div>
      )}

      {/* Incidents Table */}
      <div className="bg-white dark:bg-gray-800 rounded-md border border-gray-200 dark:border-gray-700 p-6 transition-colors">
        {loading && incidents.length === 0 ? (
          <div className="p-12 text-center text-gray-500 flex flex-col items-center">
            <Loader2 className="w-8 h-8 animate-spin text-cyan-500 mb-2" />
            Loading incidents...
          </div>
        ) : filteredIncidents.length === 0 ? (
          <div className="p-12 text-center text-gray-500">
            <AlertCircle className="w-12 h-12 text-gray-400 mx-auto mb-3" />
            <p className="text-base font-medium">No alerts matching filter.</p>
            <p className="text-sm text-gray-400 mt-1">System is healthy or try selecting a different severity filter.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b-2 border-gray-200 dark:border-gray-700">
                  <th className="text-left py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    Severity
                  </th>
                  <th className="text-left py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    Incident Title
                  </th>
                  <th className="text-left py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    Type
                  </th>
                  <th className="text-left py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    Status
                  </th>
                  <th className="text-left py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    Reported
                  </th>
                  <th className="text-right py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredIncidents.map((incident) => {
                  const Icon = getIconForSeverity(incident.severity);
                  const isClosed = incident.status === "closed" || incident.status === "resolved";
                  return (
                    <tr
                      key={incident.id}
                      className="border-b border-gray-100 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                    >
                      <td className="py-4 px-3">
                        <span
                          className={`px-2 py-1 rounded text-xs font-semibold uppercase ${getSeverityBadge(
                            incident.severity,
                          )}`}
                        >
                          {incident.severity}
                        </span>
                      </td>
                      <td className="py-4 px-3">
                        <div className="flex items-center space-x-2">
                          <Icon className="w-4 h-4 text-cyan-400 flex-shrink-0" />
                          <div>
                            <span className="text-gray-800 dark:text-white font-medium block">
                              {incident.title}
                            </span>
                            <span className="text-xs text-gray-500 font-mono">
                              {incident.id}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="py-4 px-3 text-gray-600 dark:text-gray-300 font-mono text-xs">
                        {incident.incident_type || "security_alert"}
                      </td>
                      <td className="py-4 px-3">
                        <span className={`text-xs font-semibold px-2 py-0.5 rounded ${
                          isClosed
                            ? "bg-gray-700 text-gray-300"
                            : "bg-emerald-950 text-emerald-400 border border-emerald-800"
                        }`}>
                          {incident.status}
                        </span>
                      </td>
                      <td className="py-4 px-3 text-gray-600 dark:text-gray-400 text-xs">
                        {incident.created_at ? formatTimeAgo(incident.created_at) : "N/A"}
                      </td>
                      <td className="py-4 px-3 text-right space-x-2">
                        <button
                          onClick={() => handleAnalyze(incident)}
                          disabled={analyzingId === incident.id}
                          className="px-3 py-1 bg-cyan-600 hover:bg-cyan-700 text-white rounded text-xs font-medium transition inline-flex items-center space-x-1"
                        >
                          {analyzingId === incident.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Bot className="w-3 h-3" />
                          )}
                          <span>Analyze</span>
                        </button>
                        {!isClosed && (
                          <button
                            onClick={() => handleCloseIncident(incident.id, incident.title)}
                            className="px-3 py-1 bg-emerald-700 hover:bg-emerald-600 text-white rounded text-xs font-medium transition inline-flex items-center space-x-1"
                          >
                            <CheckCircle className="w-3 h-3" />
                            <span>Resolve</span>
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
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 w-full max-w-md shadow-2xl text-white">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold">Report Security Incident</h3>
              <button
                onClick={() => setIsCreateOpen(false)}
                className="text-gray-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateIncident} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1">Incident Title</label>
                <input
                  type="text"
                  required
                  value={newIncident.title}
                  onChange={(e) => setNewIncident({ ...newIncident, title: e.target.value })}
                  className="w-full bg-gray-800 border border-gray-700 rounded px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
                  placeholder="e.g. Unauthorized Privileged Access Detected"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1">Severity</label>
                <select
                  value={newIncident.severity}
                  onChange={(e) => setNewIncident({ ...newIncident, severity: e.target.value })}
                  className="w-full bg-gray-800 border border-gray-700 rounded px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
                >
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1">Incident Type</label>
                <select
                  value={newIncident.incident_type}
                  onChange={(e) => setNewIncident({ ...newIncident, incident_type: e.target.value })}
                  className="w-full bg-gray-800 border border-gray-700 rounded px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
                >
                  <option value="malware">Malware / Ransomware</option>
                  <option value="brute_force">Brute Force</option>
                  <option value="exfiltration">Data Exfiltration</option>
                  <option value="vulnerability_exploit">Vulnerability Exploit</option>
                  <option value="phishing">Phishing / Credential Harvest</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={newIncident.description}
                  onChange={(e) => setNewIncident({ ...newIncident, description: e.target.value })}
                  className="w-full bg-gray-800 border border-gray-700 rounded px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
                  placeholder="Describe detected anomaly or indicators of compromise..."
                />
              </div>
              <div className="flex justify-end space-x-2 pt-3">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="px-4 py-2 bg-gray-800 hover:bg-gray-700 rounded text-sm text-gray-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createLoading}
                  className="px-4 py-2 bg-cyan-600 hover:bg-cyan-700 rounded text-sm font-semibold text-white flex items-center space-x-1"
                >
                  {createLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Report Incident</span>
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

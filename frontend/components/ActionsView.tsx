"use client";

import { useState, useEffect } from "react";
import {
  Play,
  CheckSquare,
  Shield,
  Loader2,
  RefreshCw,
  CheckCircle2,
} from "lucide-react";
import { incidentsApi, playbooksApi, type Incident, type Playbook, type PlaybookExecution } from "@/lib/api";
import { errorText } from "@/lib/errors";
import PlaybookApprovalQueue from "@/components/common/PlaybookApprovalQueue";
import { describeExecution } from "@/components/common/PlaybookDispatchForm";
import { useToast } from "@/components/common/Toast";
import { SkeletonRows } from "@/components/soc/SocPrimitives";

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

interface DisplayAction {
  id: string;
  index: number;
  label: string;
  category: string;
  priority: string;
  status: string;
  stepsCount: number;
  raw: Playbook;
}

export default function ActionsView() {
  const toast = useToast();
  const [actions, setActions] = useState<DisplayAction[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [executingId, setExecutingId] = useState<string | null>(null);
  // Last execution per playbook, as returned by the backend (real status, not assumed success).
  const [lastExecution, setLastExecution] = useState<Record<string, PlaybookExecution>>({});
  const [queueKey, setQueueKey] = useState(0);
  const [targetInput, setTargetInput] = useState("");
  const [selectedIncidentId, setSelectedIncidentId] = useState("");
  const [incidents, setIncidents] = useState<Incident[]>([]);

  const fetchPlaybooks = async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const [playbooks, incidentList] = await Promise.all([
        playbooksApi.list({ page_size: 50 }),
        incidentsApi.list({ page_size: 20 }).catch(() => [] as Incident[]),
      ]);
      setIncidents(incidentList || []);
      const mapped: DisplayAction[] = (playbooks || []).map((p, idx) => ({
        id: p.id,
        index: idx + 1,
        label: p.name,
        category: p.category || "Incident Response",
        priority: p.is_active ? "high" : "medium",
        status: p.is_active ? "ready" : "disabled",
        stepsCount: Array.isArray(p.steps) ? p.steps.length : 0,
        raw: p,
      }));
      setActions(mapped);
    } catch (err: unknown) {
      setError(errorText(err, "Playbooks could not be loaded"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchPlaybooks();
  }, []);

  const handleExecute = async (action: DisplayAction) => {
    setExecutingId(action.id);
    try {
      const target = targetInput.trim();
      const execution = await playbooksApi.execute(action.id, {
        incident_id: selectedIncidentId || undefined,
        parameters: {
          action_name: action.label,
          source: "ActionsView",
          ...(target ? { target } : {}),
        },
      });
      setLastExecution((prev) => ({ ...prev, [action.id]: execution }));
      setQueueKey((k) => k + 1); // a destructive step may now be waiting in the queue
      const { text } = describeExecution(execution);
      if (execution.status === "pending_approval") toast.warning(text, `${action.label} needs approval`);
      else if (execution.status === "failed") toast.error(new Error(`${action.label}: ${text}`));
      else toast.success(text, action.label);
    } catch (err: unknown) {
      toast.error(err, "Playbook could not be dispatched");
    } finally {
      setExecutingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <div className="text-white text-base font-bold tracking-widest uppercase flex items-center gap-2">
            <CheckSquare className="w-4 h-4 text-cyan-400" /> RESPONSE ACTIONS & AUTOMATED PLAYBOOKS
          </div>
          {loading && (
            <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          )}
        </div>
        <div className="flex items-center space-x-2">
          <input
            type="text"
            aria-label="Containment Target"
            value={targetInput}
            onChange={(e) => setTargetInput(e.target.value)}
            placeholder="Target IP / Host / Account (e.g. 203.0.113.45)"
            style={{
              background: C.surface,
              border: `1px solid ${C.border}`,
              color: C.text,
            }}
            className="px-2.5 py-1.5 rounded text-xs font-mono w-64 focus:outline-none focus:border-cyan-400"
          />
          <select
            aria-label="Link Incident"
            value={selectedIncidentId}
            onChange={(e) => setSelectedIncidentId(e.target.value)}
            style={{
              background: C.surface,
              border: `1px solid ${C.border}`,
              color: C.text,
            }}
            className="px-2.5 py-1.5 rounded text-xs font-mono max-w-[200px] focus:outline-none focus:border-cyan-400"
          >
            <option value="">No linked incident</option>
            {incidents.map((inc) => (
              <option key={inc.id} value={inc.id}>
                {inc.title}
              </option>
            ))}
          </select>
          <button
            onClick={() => fetchPlaybooks(true)}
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
            onClick={() => fetchPlaybooks(true)}
            className="underline hover:text-red-300 ml-4"
          >
            RETRY
          </button>
        </div>
      )}

      {/* Human-in-the-loop approval queue */}
      <PlaybookApprovalQueue
        refreshKey={queueKey}
        onChange={(ex) => setLastExecution((prev) => ({ ...prev, [ex.playbook_id]: ex }))}
      />

      {/* Actions Table */}
      <div
        style={{
          background: C.card,
          border: `1px solid ${C.border}`,
          borderRadius: 8,
          overflow: "hidden",
        }}
      >
        {loading && actions.length === 0 ? (
          <div className="p-4"><SkeletonRows rows={4} height={36} /></div>
        ) : actions.length === 0 ? (
          <div className="p-12 text-center text-slate-400 font-mono">
            <Shield className="w-10 h-10 text-slate-500 mx-auto mb-2 opacity-60" />
            <p className="text-sm font-semibold text-slate-300">{error ? "Playbooks are unavailable right now" : "No playbooks configured"}</p>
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
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>#</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>ACTION / PLAYBOOK NAME</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>CATEGORY</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>STEPS</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>STATUS</th>
                  <th className="px-4 py-3 text-right text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>EXECUTION</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "rgba(99,102,241,0.15)" }}>
                {actions.map((action) => {
                  const isExecuting = executingId === action.id;
                  const last = lastExecution[action.id];
                  const lastColor =
                    last?.status === "completed" ? "text-emerald-400"
                    : last?.status === "pending_approval" ? "text-amber-400"
                    : "text-red-400";
                  const lastLabel =
                    last?.status === "pending_approval"
                      ? `AWAITING APPROVAL: ${last.dry_run_preview?.action} → ${last.dry_run_preview?.target}`
                      : last?.status === "failed"
                      ? `FAILED: ${last.error_message || "step failed"}`
                      : last?.status === "completed"
                      ? "COMPLETED"
                      : last?.status?.toUpperCase();

                  return (
                    <tr
                      key={action.id}
                      className="hover:bg-indigo-950/20 transition-colors"
                    >
                      <td className="px-4 py-3 font-mono text-xs text-slate-500">
                        #{action.index}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center space-x-2.5">
                          <Play className="w-4 h-4 text-cyan-400 flex-shrink-0" />
                          <div>
                            <span className="text-white text-xs font-semibold block">
                              {action.label}
                            </span>
                            <span className="text-[10px] text-slate-500 font-mono">
                              {action.id}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs font-mono text-indigo-300">
                        {action.category}
                      </td>
                      <td className="px-4 py-3 text-xs font-mono text-slate-400">
                        {action.stepsCount} step(s)
                      </td>
                      <td className="px-4 py-3">
                        <span
                          style={{
                            background: action.raw.is_active ? "rgba(34,197,94,0.15)" : "rgba(127,147,184,0.15)",
                            border: `1px solid ${action.raw.is_active ? "rgba(34,197,94,0.45)" : C.border}`,
                            color: action.raw.is_active ? C.green : C.dim,
                            fontFamily: "'JetBrains Mono', monospace",
                          }}
                          className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider"
                        >
                          {action.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono">
                        {last && (
                          <span className={`text-[10px] font-semibold ${lastColor} inline-flex items-center space-x-1 mr-2 max-w-[340px] truncate align-middle`} title={lastLabel}>
                            {last.status === "completed" && <CheckCircle2 className="w-3.5 h-3.5" />}
                            <span>{lastLabel}</span>
                          </span>
                        )}
                        {(
                          <button
                            onClick={() => handleExecute(action)}
                            disabled={isExecuting || !action.raw.is_active}
                            style={{
                              background: `${C.accent}18`,
                              border: `1px solid ${C.accent}55`,
                              color: C.accent,
                            }}
                            className="px-3 py-1 rounded text-[11px] font-semibold hover:brightness-125 transition inline-flex items-center space-x-1"
                          >
                            {isExecuting ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Play className="w-3 h-3" />
                            )}
                            <span>{isExecuting ? "EXECUTING..." : "DISPATCH"}</span>
                          </button>
                        )}
                        {last?.status === "failed" && last.step_results?.length > 0 && (
                          <div className="text-[10px] text-red-300 mt-1 text-right">
                            {last.step_results.filter((s) => s.status === "failed").map((s) => s.error).join("; ")}
                          </div>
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
    </div>
  );
}

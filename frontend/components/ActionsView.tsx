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
import { playbooksApi, type Playbook } from "@/lib/api";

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
  const [actions, setActions] = useState<DisplayAction[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [executingId, setExecutingId] = useState<string | null>(null);
  const [lastExecutedId, setLastExecutedId] = useState<string | null>(null);

  const fetchPlaybooks = async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const playbooks = await playbooksApi.list({ page_size: 50 });
      const mapped: DisplayAction[] = (playbooks || []).map((p, idx) => ({
        id: p.id,
        index: idx + 1,
        label: p.name,
        category: p.category || "Incident Response",
        priority: p.is_active ? "high" : "medium",
        status: p.is_active ? "ready" : "disabled",
        stepsCount: Array.isArray(p.steps) ? p.steps.length : 3,
        raw: p,
      }));
      setActions(mapped);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to load playbooks";
      setError(msg);
      console.error("Playbooks API error:", err);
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
      await playbooksApi.execute(action.id, {
        parameters: { target: "active_threat_surface", automated: true },
      });
      setLastExecutedId(action.id);
      setTimeout(() => setLastExecutedId(null), 4000);
      await fetchPlaybooks(true);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to execute playbook");
    } finally {
      setExecutingId(null);
    }
  };

  const getPriorityColor = (priority: string) => {
    switch (priority) {
      case "critical":
        return "bg-red-500/20 text-red-400 border border-red-500/40";
      case "high":
        return "bg-amber-500/20 text-amber-400 border border-amber-500/40";
      default:
        return "bg-blue-500/20 text-blue-400 border border-blue-500/40";
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center space-x-2">
            <CheckSquare className="w-6 h-6 text-cyan-400" />
            <span>Response Actions & Playbooks</span>
          </h1>
          {loading && (
            <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
          )}
        </div>
        <div className="flex items-center space-x-2">
          <button
            onClick={() => fetchPlaybooks(true)}
            disabled={refreshing || loading}
            className="px-4 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition flex items-center space-x-2"
          >
            <RefreshCw
              className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`}
            />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-lg text-red-400 flex items-center justify-between">
          <span>{error}</span>
          <button
            onClick={() => fetchPlaybooks(true)}
            className="text-sm underline hover:text-red-300"
          >
            Retry
          </button>
        </div>
      )}

      {/* Actions Table */}
      <div className="bg-white dark:bg-gray-800 rounded-md border border-gray-200 dark:border-gray-700 p-6 transition-colors">
        {loading && actions.length === 0 ? (
          <div className="p-12 text-center text-gray-500 flex flex-col items-center">
            <Loader2 className="w-8 h-8 animate-spin text-cyan-500 mb-2" />
            Loading automated playbooks...
          </div>
        ) : actions.length === 0 ? (
          <div className="p-12 text-center text-gray-500">
            <Shield className="w-12 h-12 text-gray-400 mx-auto mb-3" />
            <p className="text-base font-medium">No response playbooks configured.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b-2 border-gray-200 dark:border-gray-700">
                  <th className="text-left py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    #
                  </th>
                  <th className="text-left py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    Action / Playbook Name
                  </th>
                  <th className="text-left py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    Category
                  </th>
                  <th className="text-left py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    Steps
                  </th>
                  <th className="text-left py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    Status
                  </th>
                  <th className="text-right py-3 px-3 font-semibold text-gray-700 dark:text-white">
                    Execution
                  </th>
                </tr>
              </thead>
              <tbody>
                {actions.map((action) => {
                  const isExecuting = executingId === action.id;
                  const isSuccess = lastExecutedId === action.id;
                  return (
                    <tr
                      key={action.id}
                      className="border-b border-gray-100 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                    >
                      <td className="py-4 px-3 font-mono text-gray-500 text-xs">
                        #{action.index}
                      </td>
                      <td className="py-4 px-3">
                        <div className="flex items-center space-x-2">
                          <Play className="w-4 h-4 text-cyan-400 flex-shrink-0" />
                          <div>
                            <span className="text-gray-800 dark:text-white font-medium block">
                              {action.label}
                            </span>
                            <span className="text-xs text-gray-500 font-mono">
                              {action.id}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="py-4 px-3 text-gray-600 dark:text-gray-300 font-mono text-xs">
                        {action.category}
                      </td>
                      <td className="py-4 px-3 text-gray-600 dark:text-gray-300 font-mono text-xs">
                        {action.stepsCount} step(s)
                      </td>
                      <td className="py-4 px-3">
                        <span
                          className={`px-2 py-0.5 rounded text-xs font-semibold ${getPriorityColor(
                            action.priority,
                          )}`}
                        >
                          {action.status}
                        </span>
                      </td>
                      <td className="py-4 px-3 text-right">
                        {isSuccess ? (
                          <span className="text-xs font-semibold text-emerald-400 inline-flex items-center space-x-1">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Executed!</span>
                          </span>
                        ) : (
                          <button
                            onClick={() => handleExecute(action)}
                            disabled={isExecuting}
                            className="px-3 py-1 bg-cyan-600 hover:bg-cyan-700 text-white rounded text-xs font-medium transition inline-flex items-center space-x-1"
                          >
                            {isExecuting ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Play className="w-3 h-3" />
                            )}
                            <span>{isExecuting ? "Executing..." : "Execute"}</span>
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
    </div>
  );
}

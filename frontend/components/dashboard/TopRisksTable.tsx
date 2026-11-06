"use client";

import { useState, useEffect } from "react";
import { ChevronDown, ChevronUp, Loader2, Flame } from "lucide-react";
import { risksApi, type Risk } from "@/lib/api";

interface TopRisksTableProps {
  onShowMore?: () => void;
}

interface DisplayRisk {
  rank: number;
  name: string;
  score: number;
  severity: string;
  affected: number;
}

export default function TopRisksTable({ onShowMore }: TopRisksTableProps) {
  const [showAll, setShowAll] = useState(false);
  const [risks, setRisks] = useState<DisplayRisk[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    const fetchRisks = async () => {
      try {
        setLoading(true);
        const response = await risksApi.getTop10();
        if (!isMounted) return;
        const mappedRisks: DisplayRisk[] = (response.risks || []).map(
          (risk: Risk, index: number) => ({
            rank: index + 1,
            name: risk.name || risk.title || "Identified Business Risk",
            score: Math.round(risk.bwvs_score || risk.priority_score || 0),
            severity: (risk.severity || (risk.bwvs_score > 70 ? "CRITICAL" : risk.bwvs_score > 40 ? "HIGH" : "MEDIUM")).toUpperCase(),
            affected: risk.affected_assets_count || (risk.asset_id ? 1 : 0),
          }),
        );
        setRisks(mappedRisks);
        setError(null);
      } catch (err: unknown) {
        if (!isMounted) return;
        setError(err instanceof Error ? err.message : "Failed to load top risks");
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchRisks();
    const interval = setInterval(fetchRisks, 30000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  const displayedRisks = showAll ? risks : risks.slice(0, 5);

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
    <div className="bg-white dark:bg-gray-800 rounded-md border border-gray-200 dark:border-gray-700 p-4 transition-colors">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center space-x-2">
          <Flame className="w-5 h-5 text-amber-500" />
          <h3 className="text-base font-semibold text-gray-900 dark:text-white">
            Top Business-Weighted Risks
          </h3>
        </div>
        {loading && <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />}
      </div>

      {error ? (
        <div className="p-3 text-xs text-red-400 bg-red-500/10 rounded border border-red-500/20">
          {error}
        </div>
      ) : risks.length === 0 && !loading ? (
        <div className="p-4 text-center text-xs text-gray-400">
          No top risks currently recorded.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-gray-200 dark:border-gray-700 text-gray-500">
                <th className="text-left py-2 px-1">#</th>
                <th className="text-left py-2 px-1">Risk</th>
                <th className="text-left py-2 px-1">Score</th>
                <th className="text-left py-2 px-1">Severity</th>
                <th className="text-right py-2 px-1">Assets</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700/50">
              {displayedRisks.map((r) => (
                <tr key={r.rank} className="hover:bg-gray-50 dark:hover:bg-gray-700/30">
                  <td className="py-2 px-1 font-bold text-cyan-400">#{r.rank}</td>
                  <td className="py-2 px-1 font-medium text-gray-800 dark:text-white truncate max-w-[140px]" title={r.name}>
                    {r.name}
                  </td>
                  <td className="py-2 px-1 font-mono">{r.score}</td>
                  <td className="py-2 px-1">
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${getSeverityColor(r.severity)}`}>
                      {r.severity}
                    </span>
                  </td>
                  <td className="py-2 px-1 text-right text-gray-400">{r.affected}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {risks.length > 5 && (
        <button
          onClick={() => {
            if (onShowMore) onShowMore();
            else setShowAll(!showAll);
          }}
          className="w-full mt-3 py-1.5 text-xs text-cyan-400 hover:text-cyan-300 flex items-center justify-center space-x-1 border-t border-gray-100 dark:border-gray-700/50"
        >
          <span>{showAll ? "Show Less" : `View All (${risks.length})`}</span>
          {showAll ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>
      )}
    </div>
  );
}

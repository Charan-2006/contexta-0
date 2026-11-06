"use client";

import { useState, useEffect } from "react";
import { ChevronDown, ChevronUp, Loader2, Flame } from "lucide-react";
import { risksApi, type Risk } from "@/lib/api";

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
        return C.red;
      case "HIGH":
        return C.warning;
      case "MEDIUM":
        return C.cyan;
      default:
        return C.green;
    }
  };

  return (
    <div
      style={{
        background: C.card,
        border: `1px solid ${C.border}`,
        borderRadius: 8,
        padding: 16,
      }}
    >
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center space-x-2">
          <Flame className="w-4 h-4 text-amber-400" />
          <h3 style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1 }} className="uppercase font-mono">
            TOP BUSINESS-WEIGHTED RISKS
          </h3>
        </div>
        {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />}
      </div>

      {error ? (
        <div className="p-3 text-xs text-red-400 bg-red-500/10 rounded border border-red-500/20 font-mono">
          {error}
        </div>
      ) : risks.length === 0 && !loading ? (
        <div className="p-4 text-center text-xs text-slate-400 font-mono">
          No risks currently catalogued.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr style={{ borderBottom: `1px solid ${C.border}`, color: C.muted }} className="text-[10px] font-mono tracking-wider">
                <th className="py-2 px-1">#</th>
                <th className="py-2 px-2">VULNERABILITY</th>
                <th className="py-2 px-2">SCORE</th>
                <th className="py-2 px-2">SEVERITY</th>
                <th className="py-2 px-2 text-right">TARGETS</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "rgba(99,102,241,0.15)" }}>
              {displayedRisks.map((risk) => {
                const sevColor = getSeverityColor(risk.severity);
                return (
                  <tr
                    key={risk.rank}
                    className="hover:bg-indigo-950/20 transition-colors"
                  >
                    <td className="py-2 px-1 font-mono text-cyan-400 font-bold">
                      #{risk.rank}
                    </td>
                    <td className="py-2 px-2">
                      <div className="text-white font-medium truncate max-w-[150px]">
                        {risk.name}
                      </div>
                    </td>
                    <td className="py-2 px-2 font-mono font-bold" style={{ color: sevColor }}>
                      {risk.score}
                    </td>
                    <td className="py-2 px-2">
                      <span
                        style={{
                          background: sevColor + "18",
                          border: `1px solid ${sevColor}55`,
                          color: sevColor,
                          fontFamily: "'JetBrains Mono', monospace",
                        }}
                        className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase"
                      >
                        {risk.severity}
                      </span>
                    </td>
                    <td className="py-2 px-2 text-right text-slate-400 font-mono">
                      {risk.affected}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {risks.length > 5 && (
        <button
          onClick={() => (onShowMore ? onShowMore() : setShowAll(!showAll))}
          style={{
            color: C.accent,
            borderTop: `1px solid ${C.border}`,
          }}
          className="w-full mt-2 pt-2 flex items-center justify-center space-x-1 text-xs font-mono font-semibold hover:brightness-125 transition"
        >
          <span>{showAll ? "COLLAPSE LIST" : `EXPAND ALL (${risks.length})`}</span>
          {showAll ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      )}
    </div>
  );
}

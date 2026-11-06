"use client";

import { useState, useEffect } from "react";
import { Brain, TrendingUp, Loader2 } from "lucide-react";
import { cvesApi, type CVE } from "@/lib/api";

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

interface Insight {
  title: string;
  confidence: number;
  description: string;
  indicators: string[];
}

function mapCVEToInsight(cve: CVE): Insight {
  const indicators: string[] = [];
  if (cve.has_exploit) indicators.push("Active Exploit");
  if (cve.is_kev) indicators.push("CISA KEV");
  if (cve.cvss_score >= 9) indicators.push("Critical");
  if (indicators.length === 0) indicators.push((cve.severity || "HIGH").toUpperCase());

  return {
    title: cve.cve_id,
    confidence: Math.round(((cve.cvss_score || 7.5) / 10) * 100),
    description:
      (cve.description || "Known vulnerability in target asset surface.").length > 120
        ? (cve.description || "").substring(0, 120) + "..."
        : cve.description || "Vulnerability correlated with enterprise assets.",
    indicators,
  };
}

export default function ThreatInsights() {
  const [insights, setInsights] = useState<Insight[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    const fetchCVEs = async () => {
      try {
        setLoading(true);
        const response = await cvesApi.getTrending(5);
        if (!isMounted) return;
        const trending = response.trending_cves || [];
        setInsights(trending.map(mapCVEToInsight));
        setError(null);
      } catch (err: unknown) {
        if (!isMounted) return;
        setError(err instanceof Error ? err.message : "Failed to load threat insights");
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchCVEs();
    const interval = setInterval(fetchCVEs, 60000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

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
          <Brain className="w-4 h-4 text-cyan-400" />
          <h3 style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1 }} className="uppercase font-mono">
            THREAT INTELLIGENCE (TRENDING CVEs)
          </h3>
        </div>
        {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />}
      </div>

      {error ? (
        <div className="p-3 text-xs text-red-400 bg-red-500/10 rounded border border-red-500/20 font-mono">
          {error}
        </div>
      ) : insights.length === 0 && !loading ? (
        <div className="p-4 text-center text-xs text-slate-400 font-mono">
          No trending threat intelligence at this time.
        </div>
      ) : (
        <div className="space-y-2">
          {insights.map((insight, index) => (
            <div
              key={index}
              style={{
                background: C.surface,
                border: `1px solid ${C.border}`,
                borderRadius: 6,
              }}
              className="p-3 hover:border-cyan-400/50 transition font-sans"
            >
              <div className="flex items-start justify-between mb-1">
                <span className="text-xs font-bold text-amber-400 font-mono">
                  {insight.title}
                </span>
                <div className="flex items-center space-x-1 font-mono text-[11px] text-emerald-400">
                  <TrendingUp className="w-3 h-3" />
                  <span>{insight.confidence}% MATCH</span>
                </div>
              </div>
              <p className="text-[11px] text-slate-300 mb-2 leading-relaxed">
                {insight.description}
              </p>
              <div className="flex flex-wrap gap-1">
                {insight.indicators.map((indicator, idx) => (
                  <span
                    key={idx}
                    style={{
                      background: "rgba(167,139,250,0.15)",
                      border: "1px solid rgba(167,139,250,0.4)",
                      color: "#A78BFA",
                      fontFamily: "'JetBrains Mono', monospace",
                    }}
                    className="px-1.5 py-0.5 text-[9px] rounded font-bold uppercase tracking-wider"
                  >
                    {indicator}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

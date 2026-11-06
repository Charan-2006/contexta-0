"use client";

import { useState, useEffect } from "react";
import { Brain, TrendingUp, Loader2 } from "lucide-react";
import { cvesApi, type CVE } from "@/lib/api";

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
    <div className="bg-white dark:bg-gray-800 rounded-md border border-gray-200 dark:border-gray-700 p-4 transition-colors">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center space-x-2">
          <Brain className="w-4 h-4 text-cyan-400" />
          <h3 className="text-base font-semibold text-gray-900 dark:text-white">
            Threat Intelligence (Trending CVEs)
          </h3>
        </div>
        {loading && <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />}
      </div>

      {error ? (
        <div className="p-3 text-xs text-red-400 bg-red-500/10 rounded border border-red-500/20">
          {error}
        </div>
      ) : insights.length === 0 && !loading ? (
        <div className="p-4 text-center text-xs text-gray-400">
          No trending threat intelligence at this time.
        </div>
      ) : (
        <div className="space-y-2">
          {insights.map((insight, index) => (
            <div
              key={index}
              className="border border-gray-200 dark:border-gray-700 rounded-md p-3 hover:border-cyan-500 transition-colors"
            >
              <div className="flex items-start justify-between mb-1">
                <h4 className="text-xs font-semibold text-gray-900 dark:text-white font-mono">
                  {insight.title}
                </h4>
                <div className="flex items-center space-x-1">
                  <TrendingUp className="w-3 h-3 text-emerald-400" />
                  <span className="text-xs font-semibold text-emerald-400">
                    {insight.confidence}%
                  </span>
                </div>
              </div>
              <p className="text-xs text-gray-600 dark:text-gray-300 mb-2">
                {insight.description}
              </p>
              <div className="flex flex-wrap gap-1">
                {insight.indicators.map((indicator, idx) => (
                  <span
                    key={idx}
                    className="px-1.5 py-0.5 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 text-[10px] rounded font-mono"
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

"use client";

import { useEffect, useState } from "react";
import {
  Shield,
  FileText,
  CheckCircle,
  AlertTriangle,
  Zap,
  BarChart3,
  RefreshCw,
} from "lucide-react";
import { reportsApi, risksApi, type ReportSummary, type Risk } from "@/lib/api";
import { errorText } from "@/lib/errors";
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

export default function ExecutiveView() {
  const [summary, setSummary] = useState<ReportSummary | null>(null);
  const [topRisks, setTopRisks] = useState<Risk[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadExecutiveData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [sumRes, risksRes] = await Promise.all([
        reportsApi.summary(),
        risksApi.getTop10(),
      ]);
      setSummary(sumRes);
      setTopRisks((risksRes?.risks || []).slice(0, 5));
    } catch (err: unknown) {
      setError(errorText(err, "Executive metrics could not be loaded"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadExecutiveData();
  }, []);

  const handleDownloadBrief = async () => {
    try {
      const blob = await reportsApi.export("json");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "contexta-board-risk-report.json";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setError(errorText(err, "Board report export failed"));
    }
  };

  const avgBwvs = summary?.risks.average_bwvs ?? 0;
  const openIncidents = summary?.incidents.open ?? 0;
  const dailyImpact = summary?.assets.total_daily_revenue_impact ?? 0;
  const ledgerValid = summary?.ledger_blocks.valid ?? false;
  const resolutionRate =
    summary && summary.incidents.total > 0
      ? Math.round((summary.incidents.resolved / summary.incidents.total) * 100)
      : 0;

  const businessMetrics = [
    {
      label: "AVG BWVS RISK SCORE",
      value: summary ? `${avgBwvs.toFixed(1)} / 100` : "—",
      sub: summary ? `${summary.risks.by_severity.critical ?? 0} critical risks` : "—",
      icon: AlertTriangle,
      color: avgBwvs >= 70 ? C.red : avgBwvs >= 40 ? C.warning : C.green,
    },
    {
      label: "DAILY REVENUE EXPOSURE",
      value: summary ? `${dailyImpact.toFixed(1)}L` : "—",
      sub: summary ? `${summary.assets.total} tracked assets (INR/day)` : "—",
      icon: Zap,
      color: C.warning,
    },
    {
      label: "INCIDENT RESOLUTION RATE",
      value: summary ? `${resolutionRate}%` : "—",
      sub: summary ? `${openIncidents} open · ${summary.incidents.resolved} resolved` : "—",
      icon: CheckCircle,
      color: C.green,
    },
    {
      label: "AUDIT LEDGER STATUS",
      value: summary ? (ledgerValid ? "VERIFIED" : "CHECK") : "—",
      sub: summary ? `${summary.ledger_blocks.count} blocks · ${summary.security_logs.total} logs` : "—",
      icon: BarChart3,
      color: ledgerValid ? C.accent : C.red,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <div className="text-white text-base font-bold tracking-widest uppercase flex items-center gap-2">
            <Shield className="w-4 h-4 text-amber-400" /> EXECUTIVE BOARD RISK DASHBOARD
          </div>
          <p style={{ color: C.muted, fontSize: 11 }} className="mt-0.5">
            Live enterprise risk posture derived from persisted BWVS, incident, and asset telemetry
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={loadExecutiveData}
            disabled={loading}
            style={{ background: C.surface, border: `1px solid ${C.border}`, color: C.muted }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-mono hover:text-white transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>REFRESH</span>
          </button>
          <button
            onClick={handleDownloadBrief}
            style={{ background: `${C.accent}22`, border: `1px solid ${C.accent}55`, color: C.accent }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-mono font-semibold tracking-wider hover:brightness-125 transition"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>EXPORT BOARD REPORT</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          style={{ background: "rgba(239,68,68,0.15)", border: "1px solid rgba(239,68,68,0.45)", color: "#FCA5A5" }}
          className="p-2.5 rounded text-xs font-mono"
        >
          {error}
        </div>
      )}

      {/* Business Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        {businessMetrics.map((metric, index) => {
          const Icon = metric.icon;
          return (
            <div
              key={index}
              style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 14 }}
            >
              <div className="flex items-center justify-between mb-2">
                <Icon className="w-5 h-5" style={{ color: metric.color }} />
                <span style={{ color: C.dim, fontFamily: "'JetBrains Mono', monospace", fontSize: 10 }}>
                  LIVE DB
                </span>
              </div>
              <div
                style={{
                  color: metric.color,
                  fontSize: 22,
                  fontWeight: 700,
                  fontFamily: "'JetBrains Mono', monospace",
                  lineHeight: 1.1,
                }}
              >
                {metric.value}
              </div>
              <div style={{ color: C.muted, fontSize: 10, letterSpacing: 1.2, fontWeight: 700, marginTop: 4 }}>
                {metric.label}
              </div>
              <div style={{ color: C.dim, fontSize: 10, marginTop: 4 }}>{metric.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Asset Criticality & Top Risks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
          <div style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>
            ASSET CRITICALITY EXPOSURE BREAKDOWN
          </div>
          <div className="space-y-3 font-mono text-xs">
            {summary &&
              Object.entries(summary.assets.by_criticality).map(([tier, count]) => (
                <div
                  key={tier}
                  className="flex justify-between items-center pb-2.5 border-b"
                  style={{ borderColor: "rgba(99,102,241,0.15)" }}
                >
                  <span className="text-slate-300 uppercase">{tier.replace(/_/g, " ")}</span>
                  <span className="font-bold text-cyan-400 text-sm">{count} assets</span>
                </div>
              ))}
            <div className="flex justify-between items-center pt-1 font-bold">
              <span className="text-white uppercase tracking-wider text-xs">Total Daily Revenue At Risk</span>
              <span className="text-amber-400 text-base">{summary ? `${dailyImpact.toFixed(2)}L INR/day` : "—"}</span>
            </div>
          </div>
        </div>

        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
          <div style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>
            TOP BUSINESS-WEIGHTED RISKS
          </div>
          <div className="space-y-2.5">
            {loading && topRisks.length === 0 ? (
              <SkeletonRows rows={5} height={26} />
            ) : topRisks.length === 0 ? (
              <div className="text-xs text-slate-400 font-mono">{error ? "Unavailable right now." : "No prioritized risks recorded."}</div>
            ) : (
              topRisks.map((risk) => {
                const score = Math.round(risk.bwvs_score ?? risk.priority_score ?? 0);
                const color = score >= 80 ? C.red : score >= 60 ? C.warning : C.cyan;
                return (
                  <div key={risk.id} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-200 font-semibold truncate pr-3">{risk.title}</span>
                      <span className="font-mono font-bold" style={{ color }}>
                        {score}/100
                      </span>
                    </div>
                    <div style={{ background: C.surface }} className="w-full rounded-full h-1.5 overflow-hidden">
                      <div
                        className="h-1.5 rounded-full transition-all"
                        style={{ width: `${Math.min(100, Math.max(0, score))}%`, background: color }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

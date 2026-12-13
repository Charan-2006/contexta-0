"use client";

import { useEffect, useState } from "react";
import {
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { Download, RefreshCw, BarChart3, Loader2, ShieldCheck } from "lucide-react";
import { reportsApi, type ReportSummary } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { parseApiDate } from "@/lib/time";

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

const PIE_COLORS = [C.red, C.warning, C.cyan, C.green, C.purple];

function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) {
    return "N/A";
  }
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  if (seconds < 3600) return `${(seconds / 60).toFixed(1)}m`;
  return `${(seconds / 3600).toFixed(1)}h`;
}

export default function ReportsView() {
  const [summary, setSummary] = useState<ReportSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState<"csv" | "json" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await reportsApi.summary();
      setSummary(data);
    } catch (err: unknown) {
      setError(errorText(err, "Report summary could not be loaded"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSummary();
  }, []);

  const handleExport = async (format: "csv" | "json") => {
    setExporting(format);
    setError(null);
    try {
      const blob = await reportsApi.export(format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `contexta-security-report.${format}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setError(errorText(err, `${format.toUpperCase()} export failed`));
    } finally {
      setExporting(null);
    }
  };

  const riskSeverityData = summary
    ? [
        { name: "Critical", count: summary.risks.by_severity.critical || 0 },
        { name: "High", count: summary.risks.by_severity.high || 0 },
        { name: "Medium", count: summary.risks.by_severity.medium || 0 },
        { name: "Low", count: summary.risks.by_severity.low || 0 },
      ]
    : [];

  const incidentAndLogData = summary
    ? ["critical", "high", "medium", "low"].map((sev) => ({
        severity: sev.toUpperCase(),
        incidents: summary.incidents.by_severity[sev] || 0,
        logs: summary.security_logs.by_severity[sev] || 0,
      }))
    : [];

  const assetCriticalityData = summary
    ? Object.entries(summary.assets.by_criticality).map(([k, v]) => ({
        criticality: k.replace(/_/g, " ").toUpperCase(),
        count: v,
      }))
    : [];

  const pendingText = error ? "Unavailable" : "Loading...";
  const reportCards = [
    {
      title: "TOTAL INCIDENTS",
      value: summary ? String(summary.incidents.total) : "—",
      sub: summary ? `${summary.incidents.open} open · ${summary.incidents.resolved} resolved` : pendingText,
      color: C.cyan,
    },
    {
      title: "AVG RESOLUTION (MTTR)",
      value: summary ? formatDuration(summary.incidents.mttr_seconds) : "—",
      sub: summary ? `MTTD: ${formatDuration(summary.incidents.mttd_seconds)}` : pendingText,
      color: C.green,
    },
    {
      title: "CRITICAL RISKS",
      value: summary ? String(summary.risks.by_severity.critical || 0) : "—",
      sub: summary ? `Avg BWVS: ${summary.risks.average_bwvs}/100` : pendingText,
      color: C.red,
    },
    {
      title: "LEDGER INTEGRITY",
      value: summary ? (summary.ledger_blocks.valid ? "VERIFIED" : "INVALID") : "—",
      sub: summary ? `${summary.ledger_blocks.count} blocks · ${summary.security_logs.total} SIEM logs` : pendingText,
      color: summary?.ledger_blocks.valid ? C.green : C.warning,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <div className="text-white text-base font-bold tracking-widest uppercase flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-purple-400" /> SECURITY REPORTS & LIVE TELEMETRY
          </div>
          <p style={{ color: C.muted, fontSize: 11 }} className="mt-0.5">
            Aggregated from stored incidents, risks, assets, logs and the audit ledger
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={loadSummary}
            disabled={loading}
            style={{ background: C.surface, border: `1px solid ${C.border}`, color: C.muted }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-mono hover:text-white transition"
          >
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
            <span>REFRESH</span>
          </button>
          <button
            onClick={() => handleExport("csv")}
            disabled={exporting !== null}
            style={{ background: `${C.accent}22`, border: `1px solid ${C.accent}55`, color: C.accent }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-mono font-semibold tracking-wider hover:brightness-125 transition"
          >
            {exporting === "csv" ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            <span>EXPORT CSV</span>
          </button>
          <button
            onClick={() => handleExport("json")}
            disabled={exporting !== null}
            style={{ background: `${C.purple}22`, border: `1px solid ${C.purple}55`, color: C.purple }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-mono font-semibold tracking-wider hover:brightness-125 transition"
          >
            {exporting === "json" ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            <span>EXPORT JSON</span>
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

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        {reportCards.map((card, idx) => (
          <div
            key={idx}
            style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 14 }}
          >
            <div style={{ color: C.muted, fontSize: 10, letterSpacing: 1.5, fontWeight: 700 }}>
              {card.title}
            </div>
            <div
              style={{
                color: card.color,
                fontSize: 24,
                fontWeight: 700,
                fontFamily: "'JetBrains Mono', monospace",
                lineHeight: 1.1,
                marginTop: 8,
              }}
            >
              {card.value}
            </div>
            <div style={{ color: C.dim, fontSize: 10, fontFamily: "'JetBrains Mono', monospace", marginTop: 6 }}>
              {card.sub}
            </div>
          </div>
        ))}
      </div>

      {/* Main Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
          <div style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>
            INCIDENTS & SECURITY LOGS BY SEVERITY
          </div>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={incidentAndLogData}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(99,102,241,0.15)" />
              <XAxis dataKey="severity" stroke="#7F93B8" fontSize={11} tickLine={false} />
              <YAxis stroke="#7F93B8" fontSize={11} tickLine={false} allowDecimals={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: C.surface,
                  border: `1px solid ${C.border2}`,
                  borderRadius: "6px",
                  color: C.text,
                  fontSize: "11px",
                  fontFamily: "'JetBrains Mono', monospace",
                }}
              />
              <Legend wrapperStyle={{ fontSize: 11, color: C.muted }} />
              <Bar dataKey="incidents" name="Incidents" fill={C.indigo} radius={[4, 4, 0, 0]} />
              <Bar dataKey="logs" name="SIEM Logs" fill={C.cyan} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
          <div style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>
            RISKS BY BWVS SEVERITY TIER
          </div>
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie data={riskSeverityData} cx="50%" cy="50%" labelLine={false} outerRadius={85} dataKey="count">
                {riskSeverityData.map((_, index) => (
                  <Cell key={`cell-${index}`} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{
                  backgroundColor: C.surface,
                  border: `1px solid ${C.border2}`,
                  borderRadius: "6px",
                  color: C.text,
                  fontSize: "11px",
                  fontFamily: "'JetBrains Mono', monospace",
                }}
              />
              <Legend wrapperStyle={{ fontSize: 11, color: C.muted }} />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Asset Criticality & Ledger Verification */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
          <div style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>
            ASSETS BY BUSINESS CRITICALITY ({summary?.assets.total ?? 0} TOTAL)
          </div>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={assetCriticalityData}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(99,102,241,0.15)" />
              <XAxis dataKey="criticality" stroke="#7F93B8" fontSize={10} tickLine={false} />
              <YAxis stroke="#7F93B8" fontSize={11} tickLine={false} allowDecimals={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: C.surface,
                  border: `1px solid ${C.border2}`,
                  borderRadius: "6px",
                  color: C.text,
                  fontSize: "11px",
                  fontFamily: "'JetBrains Mono', monospace",
                }}
              />
              <Bar dataKey="count" name="Assets" fill={C.purple} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
          <div style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>
            AUDIT CHAIN & SNAPSHOT METADATA
          </div>
          <div className="space-y-3 font-mono text-xs">
            <div className="flex items-center justify-between p-2.5 rounded" style={{ background: C.surface }}>
              <span className="text-slate-300 flex items-center gap-2">
                <ShieldCheck size={15} className="text-emerald-400" /> Blockchain Chain Integrity
              </span>
              <span className={summary?.ledger_blocks.valid ? "text-emerald-400 font-bold" : "text-amber-400 font-bold"}>
                {summary ? `${summary.ledger_blocks.blocks_verified}/${summary.ledger_blocks.count} VERIFIED` : "—"}
              </span>
            </div>
            <div className="flex items-center justify-between p-2.5 rounded" style={{ background: C.surface }}>
              <span className="text-slate-300">Daily Revenue At Risk (Asset Sum)</span>
              <span className="text-cyan-400 font-bold">
                {summary ? `${summary.assets.total_daily_revenue_impact}L INR/day` : "—"}
              </span>
            </div>
            <div className="flex items-center justify-between p-2.5 rounded" style={{ background: C.surface }}>
              <span className="text-slate-300">Mean Time To Detect (MTTD)</span>
              <span className="text-slate-200 font-bold">
                {summary ? formatDuration(summary.incidents.mttd_seconds) : "—"}
              </span>
            </div>
            <div className="flex items-center justify-between p-2.5 rounded" style={{ background: C.surface }}>
              <span className="text-slate-300">Last Generated</span>
              <span className="text-slate-400">
                {parseApiDate(summary?.generated_at)?.toLocaleString() || "—"}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

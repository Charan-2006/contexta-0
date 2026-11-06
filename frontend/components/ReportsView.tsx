"use client";

import {
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  AreaChart,
  Area,
} from "recharts";
import { Download, FileText, BarChart3 } from "lucide-react";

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

const PIE_COLORS = [C.cyan, C.purple, C.indigo, C.warning, C.green, C.red];

export default function ReportsView() {
  const monthlyIncidents = [
    { month: "Jan", incidents: 32, resolved: 28, pending: 4 },
    { month: "Feb", incidents: 45, resolved: 38, pending: 7 },
    { month: "Mar", incidents: 38, resolved: 34, pending: 4 },
    { month: "Apr", incidents: 52, resolved: 45, pending: 7 },
    { month: "May", incidents: 48, resolved: 42, pending: 6 },
    { month: "Jun", incidents: 61, resolved: 54, pending: 7 },
  ];

  const vulnerabilityTypes = [
    { name: "SQL Injection", value: 28 },
    { name: "Cross-Site Scripting", value: 24 },
    { name: "Auth Breakdown", value: 32 },
    { name: "Weak Encryption", value: 21 },
    { name: "API Security", value: 26 },
    { name: "Other Anomaly", value: 30 },
  ];

  const complianceData = [
    { framework: "ISO 27001", compliant: 87, percentage: 87 },
    { framework: "GDPR", compliant: 92, percentage: 92 },
    { framework: "HIPAA", compliant: 79, percentage: 79 },
    { framework: "PCI-DSS", compliant: 84, percentage: 84 },
    { framework: "SOC 2 Type II", compliant: 91, percentage: 91 },
  ];

  const spendingData = [
    { category: "Incident Response", amount: 245 },
    { category: "Vulnerability Mgmt", amount: 189 },
    { category: "Access Control", amount: 156 },
    { category: "Network Security", amount: 234 },
    { category: "Data Protection", amount: 178 },
    { category: "Threat Intel Feeds", amount: 92 },
  ];

  const threatTrend = [
    { week: "Wk 1", phishing: 12, malware: 8, ddos: 4, zero_day: 1 },
    { week: "Wk 2", phishing: 15, malware: 11, ddos: 6, zero_day: 2 },
    { week: "Wk 3", phishing: 9, malware: 14, ddos: 5, zero_day: 1 },
    { week: "Wk 4", phishing: 18, malware: 12, ddos: 8, zero_day: 3 },
    { week: "Wk 5", phishing: 22, malware: 16, ddos: 7, zero_day: 2 },
    { week: "Wk 6", phishing: 19, malware: 15, ddos: 9, zero_day: 4 },
  ];

  const riskTimeline = [
    { date: "Day 1", score: 68 },
    { date: "Day 5", score: 72 },
    { date: "Day 10", score: 64 },
    { date: "Day 15", score: 79 },
    { date: "Day 20", score: 75 },
    { date: "Day 25", score: 71 },
    { date: "Day 30", score: 67 },
  ];

  const reportCards = [
    { title: "TOTAL INCIDENTS", value: "283", change: "↓ 12%", trend: "down", color: C.cyan },
    { title: "AVG RESOLUTION TIME", value: "4.2h", change: "↓ 18%", trend: "down", color: C.green },
    { title: "CRITICAL VULNS", value: "18", change: "↑ 3", trend: "up", color: C.red },
    { title: "COMPLIANCE INDEX", value: "86.6%", change: "↑ 2.4%", trend: "up", color: C.purple },
  ];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="text-white text-base font-bold tracking-widest uppercase flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-purple-400" /> SECURITY REPORTS & ANALYTICS INTELLIGENCE
          </div>
          <p style={{ color: C.muted, fontSize: 11 }} className="mt-0.5">
            Comprehensive telemetry summaries and executive risk vectors
          </p>
        </div>
        <button
          onClick={() => alert("Report generation compiled. Ledger export ready.")}
          style={{
            background: `${C.accent}22`,
            border: `1px solid ${C.accent}55`,
            color: C.accent,
          }}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-mono font-semibold tracking-wider hover:brightness-125 transition"
        >
          <Download size={14} />
          <span>EXPORT ALL REPORTS</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-4 gap-3">
        {reportCards.map((card, idx) => (
          <div
            key={idx}
            style={{
              background: C.card,
              border: `1px solid ${C.border}`,
              borderRadius: 8,
              padding: 14,
            }}
          >
            <div style={{ color: C.muted, fontSize: 10, letterSpacing: 1.5, fontWeight: 700 }}>
              {card.title}
            </div>
            <div className="flex items-baseline justify-between mt-2">
              <div
                style={{
                  color: card.color,
                  fontSize: 24,
                  fontWeight: 700,
                  fontFamily: "'JetBrains Mono', monospace",
                  lineHeight: 1,
                }}
              >
                {card.value}
              </div>
              <div
                style={{
                  color: card.trend === "up" && card.color === C.red ? C.red : C.green,
                  fontSize: 11,
                  fontFamily: "'JetBrains Mono', monospace",
                  fontWeight: 600,
                }}
              >
                {card.change}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Main Charts Grid */}
      <div className="grid grid-cols-2 gap-4">
        {/* Monthly Incidents */}
        <div
          style={{
            background: C.card,
            border: `1px solid ${C.border}`,
            borderRadius: 8,
            padding: 16,
          }}
        >
          <div style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>
            MONTHLY SECURITY INCIDENTS (TRIAGE VS RESOLVED)
          </div>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={monthlyIncidents}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(99,102,241,0.15)" />
              <XAxis dataKey="month" stroke="#7F93B8" fontSize={11} tickLine={false} />
              <YAxis stroke="#7F93B8" fontSize={11} tickLine={false} />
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
              <Bar dataKey="resolved" name="Resolved" fill={C.green} radius={[4, 4, 0, 0]} />
              <Bar dataKey="pending" name="Pending" fill={C.warning} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Vulnerability Distribution */}
        <div
          style={{
            background: C.card,
            border: `1px solid ${C.border}`,
            borderRadius: 8,
            padding: 16,
          }}
        >
          <div style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>
            VULNERABILITY DISTRIBUTION BY EXPLOIT VETOR
          </div>
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie
                data={vulnerabilityTypes}
                cx="50%"
                cy="50%"
                labelLine={false}
                outerRadius={85}
                dataKey="value"
              >
                {vulnerabilityTypes.map((entry, index) => (
                  <Cell
                    key={`cell-${index}`}
                    fill={PIE_COLORS[index % PIE_COLORS.length]}
                  />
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

      {/* Threat Activity Trends */}
      <div
        style={{
          background: C.card,
          border: `1px solid ${C.border}`,
          borderRadius: 8,
          padding: 16,
        }}
      >
        <div style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>
          THREAT ACTIVITY TRENDS (LAST 6 WEEKS)
        </div>
        <ResponsiveContainer width="100%" height={260}>
          <AreaChart data={threatTrend}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(99,102,241,0.15)" />
            <XAxis dataKey="week" stroke="#7F93B8" fontSize={11} tickLine={false} />
            <YAxis stroke="#7F93B8" fontSize={11} tickLine={false} />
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
            <Area
              type="monotone"
              dataKey="phishing"
              name="Phishing"
              stackId="1"
              stroke={C.red}
              fill={C.red}
              fillOpacity={0.4}
            />
            <Area
              type="monotone"
              dataKey="malware"
              name="Malware"
              stackId="1"
              stroke={C.warning}
              fill={C.warning}
              fillOpacity={0.4}
            />
            <Area
              type="monotone"
              dataKey="ddos"
              name="DDoS"
              stackId="1"
              stroke={C.cyan}
              fill={C.cyan}
              fillOpacity={0.4}
            />
            <Area
              type="monotone"
              dataKey="zero_day"
              name="Zero-Day"
              stackId="1"
              stroke={C.purple}
              fill={C.purple}
              fillOpacity={0.4}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      {/* Risk Score & Report Documents */}
      <div className="grid grid-cols-3 gap-4">
        {/* Risk Score Trend */}
        <div
          className="col-span-2"
          style={{
            background: C.card,
            border: `1px solid ${C.border}`,
            borderRadius: 8,
            padding: 16,
          }}
        >
          <div style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>
            ORGANIZATIONAL RISK SCORE VELOCITY
          </div>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={riskTimeline}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(99,102,241,0.15)" />
              <XAxis dataKey="date" stroke="#7F93B8" fontSize={11} tickLine={false} />
              <YAxis stroke="#7F93B8" domain={[0, 100]} fontSize={11} tickLine={false} />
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
              <Line
                type="monotone"
                dataKey="score"
                name="BWVS Score"
                stroke={C.cyan}
                strokeWidth={2.5}
                dot={{ fill: C.cyan, r: 4 }}
                activeDot={{ r: 6 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* Report Documents */}
        <div
          style={{
            background: C.card,
            border: `1px solid ${C.border}`,
            borderRadius: 8,
            padding: 16,
          }}
        >
          <div style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>
            REPORT DOCUMENTS
          </div>
          <div className="space-y-2">
            {[
              { name: "Quarterly Security Audit", date: "Jan 31, 2026", size: "4.2 MB" },
              { name: "Incident Response Log", date: "Jan 29, 2026", size: "2.8 MB" },
              { name: "Vulnerability Assessment", date: "Jan 27, 2026", size: "3.5 MB" },
              { name: "Compliance Status Update", date: "Jan 25, 2026", size: "1.9 MB" },
              { name: "Threat Intelligence Brief", date: "Jan 24, 2026", size: "2.1 MB" },
            ].map((doc, idx) => (
              <div
                key={idx}
                style={{
                  background: C.surface,
                  border: `1px solid ${C.border}`,
                  borderRadius: 6,
                }}
                className="flex items-center gap-2.5 p-2.5 hover:border-cyan-400/40 cursor-pointer transition"
              >
                <FileText size={16} className="text-cyan-400 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-white truncate">
                    {doc.name}
                  </p>
                  <p className="text-[10px] text-slate-400 font-mono">
                    {doc.date} · {doc.size}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Compliance Framework Status */}
      <div
        style={{
          background: C.card,
          border: `1px solid ${C.border}`,
          borderRadius: 8,
          padding: 16,
        }}
      >
        <div style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>
          REGULATORY COMPLIANCE FRAMEWORK STATUS
        </div>
        <div className="space-y-3">
          {complianceData.map((framework, idx) => (
            <div key={idx} className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">
                  {framework.framework}
                </span>
                <span className="text-xs font-mono font-bold text-cyan-400">
                  {framework.percentage}%
                </span>
              </div>
              <div style={{ background: C.surface }} className="w-full rounded-full h-1.5 overflow-hidden">
                <div
                  className="h-1.5 rounded-full transition-all"
                  style={{
                    width: `${framework.percentage}%`,
                    background: `linear-gradient(90deg, ${C.cyan}, ${C.green})`,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

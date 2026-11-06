"use client";

import {
  TrendingUp,
  DollarSign,
  Shield,
  FileText,
  CheckCircle,
  AlertTriangle,
  Zap,
  BarChart3,
} from "lucide-react";
import { useState } from "react";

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
  const [selectedQuarter, setSelectedQuarter] = useState("Q4");

  const businessMetrics = [
    {
      label: "BUSINESS RISK SCORE",
      value: "7.8 / 10",
      trend: "↑ +0.5",
      icon: AlertTriangle,
      color: C.red,
    },
    {
      label: "FINANCIAL EXPOSURE",
      value: "$8.2M",
      trend: "↑ +12%",
      icon: Zap,
      color: C.warning,
    },
    {
      label: "COMPLIANCE STATUS",
      value: "94%",
      trend: "↑ +2%",
      icon: CheckCircle,
      color: C.green,
    },
    {
      label: "RISK VELOCITY",
      value: "RISING",
      trend: "↑ CRIT",
      icon: BarChart3,
      color: C.accent,
    },
  ];

  const complianceFrameworks = [
    { name: "SOC 2 Type II", status: 98, color: C.green },
    { name: "ISO 27001", status: 96, color: C.green },
    { name: "GDPR", status: 92, color: C.green },
    { name: "HIPAA", status: 88, color: C.warning },
    { name: "PCI DSS", status: 85, color: C.warning },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-white text-base font-bold tracking-widest uppercase flex items-center gap-2">
            <Shield className="w-4 h-4 text-amber-400" /> EXECUTIVE BOARD RISK DASHBOARD
          </div>
          <p style={{ color: C.muted, fontSize: 11 }} className="mt-0.5">
            CISO & Board-level quantifiable cyber risk assessment
          </p>
        </div>
        <button
          onClick={() => alert("Board Briefing Summary exported to immutable ledger.")}
          style={{
            background: `${C.accent}22`,
            border: `1px solid ${C.accent}55`,
            color: C.accent,
          }}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-mono font-semibold tracking-wider hover:brightness-125 transition"
        >
          <FileText className="w-3.5 h-3.5" />
          <span>GENERATE BOARD REPORT</span>
        </button>
      </div>

      {/* Business Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        {businessMetrics.map((metric, index) => {
          const Icon = metric.icon;
          return (
            <div
              key={index}
              style={{
                background: C.card,
                border: `1px solid ${C.border}`,
                borderRadius: 8,
                padding: 14,
              }}
            >
              <div className="flex items-center justify-between mb-2">
                <Icon className="w-5 h-5" style={{ color: metric.color }} />
                <span
                  style={{
                    color: metric.color,
                    fontFamily: "'JetBrains Mono', monospace",
                    fontSize: 10,
                    fontWeight: 700,
                  }}
                >
                  {metric.trend}
                </span>
              </div>
              <div
                style={{
                  color: metric.color,
                  fontSize: 24,
                  fontWeight: 700,
                  fontFamily: "'JetBrains Mono', monospace",
                  lineHeight: 1.1,
                }}
              >
                {metric.value}
              </div>
              <div
                style={{
                  color: C.muted,
                  fontSize: 10,
                  letterSpacing: 1.2,
                  fontWeight: 700,
                  marginTop: 4,
                }}
              >
                {metric.label}
              </div>
            </div>
          );
        })}
      </div>

      {/* Financial Impact & Compliance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Financial Exposure */}
        <div
          style={{
            background: C.card,
            border: `1px solid ${C.border}`,
            borderRadius: 8,
            padding: 16,
          }}
        >
          <div style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>
            FINANCIAL EXPOSURE ANALYSIS ($ USD)
          </div>
          <div className="space-y-3 font-mono text-xs">
            <div className="flex justify-between items-center pb-2.5 border-b" style={{ borderColor: "rgba(99,102,241,0.15)" }}>
              <span className="text-slate-300">Potential Breach Containment Cost</span>
              <span className="font-bold text-red-400 text-sm">$4.5M</span>
            </div>
            <div className="flex justify-between items-center pb-2.5 border-b" style={{ borderColor: "rgba(99,102,241,0.15)" }}>
              <span className="text-slate-300">Ransomware Interruption Impact</span>
              <span className="font-bold text-red-400 text-sm">$2.8M</span>
            </div>
            <div className="flex justify-between items-center pb-2.5 border-b" style={{ borderColor: "rgba(99,102,241,0.15)" }}>
              <span className="text-slate-300">Regulatory Fine Exposure (GDPR/SEC)</span>
              <span className="font-bold text-amber-400 text-sm">$900K</span>
            </div>
            <div className="flex justify-between items-center pt-1 font-bold">
              <span className="text-white uppercase tracking-wider text-xs">Aggregate Business Exposure</span>
              <span className="text-cyan-400 text-base">$8.2M</span>
            </div>
          </div>
        </div>

        {/* Compliance Status */}
        <div
          style={{
            background: C.card,
            border: `1px solid ${C.border}`,
            borderRadius: 8,
            padding: 16,
          }}
        >
          <div style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>
            COMPLIANCE AUDIT ATTESTATION
          </div>
          <div className="space-y-3">
            {complianceFrameworks.map((framework, index) => (
              <div key={index} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300 font-semibold">{framework.name}</span>
                  <span className="font-mono font-bold text-white">{framework.status}%</span>
                </div>
                <div style={{ background: C.surface }} className="w-full rounded-full h-1.5 overflow-hidden">
                  <div
                    className="h-1.5 rounded-full transition-all"
                    style={{
                      width: `${framework.status}%`,
                      background: framework.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Quarterly Risk Trends */}
      <div
        style={{
          background: C.card,
          border: `1px solid ${C.border}`,
          borderRadius: 8,
          padding: 16,
        }}
      >
        <div style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>
          QUARTERLY BUSINESS RISK TRENDS
        </div>
        <div className="grid grid-cols-4 gap-3">
          {[
            { quarter: "Q1", score: 6.8, color: C.cyan },
            { quarter: "Q2", score: 7.2, color: C.cyan },
            { quarter: "Q3", score: 7.5, color: C.warning },
            { quarter: "Q4", score: 7.8, color: C.red },
          ].map((item) => (
            <button
              key={item.quarter}
              onClick={() => setSelectedQuarter(item.quarter)}
              style={{
                background: selectedQuarter === item.quarter ? "rgba(34,211,238,0.12)" : C.surface,
                border: `1px solid ${selectedQuarter === item.quarter ? C.accent : C.border}`,
              }}
              className="text-center p-3 rounded-lg transition-all cursor-pointer font-mono"
            >
              <div
                style={{
                  color: selectedQuarter === item.quarter ? C.accent : C.text,
                  fontSize: 20,
                  fontWeight: 700,
                }}
              >
                {item.quarter} 2026
              </div>
              <div
                style={{
                  color: item.color,
                  fontSize: 11,
                  marginTop: 3,
                  fontWeight: 600,
                }}
              >
                RISK: {item.score} / 10
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

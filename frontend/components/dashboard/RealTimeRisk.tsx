"use client";

import { Activity, TrendingUp, TrendingDown } from "lucide-react";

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
  warning: "#F59E0B",
  red: "#EF4444",
  green: "#22C55E",
};

export default function RealTimeRisk() {
  const riskMetrics = [
    { label: "CRITICAL THREATS", value: 12, trend: "up", change: "+3", color: C.red },
    { label: "VULNERABILITIES IN SCOPE", value: 47, trend: "down", change: "-5", color: C.warning },
    { label: "BWVS COMPOSITE SCORE", value: "78 / 100", trend: "up", change: "+2", color: C.cyan },
  ];

  return (
    <div
      style={{
        background: C.card,
        border: `1px solid ${C.border}`,
        borderRadius: 8,
        padding: 16,
      }}
    >
      <div className="flex items-center space-x-2 mb-3">
        <Activity className="w-4 h-4 text-cyan-400" />
        <h3 style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1 }} className="uppercase font-mono">
          REAL-TIME RISK COMPOSITE
        </h3>
      </div>
      <div className="space-y-3 font-mono">
        {riskMetrics.map((metric, index) => (
          <div
            key={index}
            style={{
              background: C.surface,
              border: `1px solid ${C.border}`,
              borderRadius: 6,
              padding: "10px 12px",
            }}
            className="flex items-center justify-between"
          >
            <div className="flex-1">
              <p style={{ color: C.muted, fontSize: 10, letterSpacing: 1 }}>{metric.label}</p>
              <p style={{ color: metric.color }} className="text-xl font-bold mt-0.5">
                {metric.value}
              </p>
            </div>
            <div className="flex items-center space-x-1">
              {metric.trend === "up" ? (
                <TrendingUp className="w-3.5 h-3.5" style={{ color: metric.color }} />
              ) : (
                <TrendingDown className="w-3.5 h-3.5 text-emerald-400" />
              )}
              <span
                style={{ color: metric.trend === "up" ? metric.color : C.green }}
                className="text-xs font-bold"
              >
                {metric.change}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

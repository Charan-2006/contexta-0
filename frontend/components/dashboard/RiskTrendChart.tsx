"use client";

import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";

const C = {
  surface: "#0B1224",
  card: "#121A33",
  border: "rgba(99,102,241,0.25)",
  border2: "rgba(99,102,241,0.35)",
  text: "#E6EDF8",
  muted: "#9FB2D4",
  accent: "#22D3EE",
  cyan: "#22D3EE",
  warning: "#F59E0B",
  red: "#EF4444",
};

export default function RiskTrendChart() {
  const data = [
    { date: "Jan 24", critical: 12, high: 34, medium: 56, low: 23 },
    { date: "Jan 27", critical: 15, high: 38, medium: 52, low: 21 },
    { date: "Jan 30", critical: 18, high: 42, medium: 48, low: 19 },
    { date: "Feb 02", critical: 22, high: 45, medium: 51, low: 22 },
    { date: "Feb 05", critical: 19, high: 41, medium: 54, low: 24 },
    { date: "Feb 08", critical: 23, high: 47, medium: 49, low: 20 },
    { date: "Feb 11", critical: 26, high: 52, medium: 46, low: 18 },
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
      <h3 style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1 }} className="uppercase font-mono mb-3">
        RISK VELOCITY TREND (LAST 30 DAYS)
      </h3>
      <ResponsiveContainer width="100%" height={180}>
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(99,102,241,0.15)" />
          <XAxis dataKey="date" tick={{ fontSize: 10 }} stroke="#7F93B8" tickLine={false} />
          <YAxis tick={{ fontSize: 10 }} stroke="#7F93B8" tickLine={false} />
          <Tooltip
            contentStyle={{
              backgroundColor: C.surface,
              border: `1px solid ${C.border2}`,
              borderRadius: "6px",
              color: C.text,
              fontSize: "10px",
              fontFamily: "'JetBrains Mono', monospace",
            }}
          />
          <Legend wrapperStyle={{ fontSize: "10px", color: C.muted }} />
          <Line type="monotone" dataKey="critical" stroke={C.red} strokeWidth={2} dot={{ r: 2 }} />
          <Line type="monotone" dataKey="high" stroke={C.warning} strokeWidth={2} dot={{ r: 2 }} />
          <Line type="monotone" dataKey="medium" stroke={C.cyan} strokeWidth={2} dot={{ r: 2 }} />
          <Line type="monotone" dataKey="low" stroke="#7F93B8" strokeWidth={1.5} dot={{ r: 2 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

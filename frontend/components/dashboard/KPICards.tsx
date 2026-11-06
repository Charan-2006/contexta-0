"use client";

import { Shield, AlertTriangle, Server, Clock, Activity } from "lucide-react";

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
  green: "#22C55E",
};

export default function KPICards() {
  const kpis = [
    {
      label: "OVERALL BWVS RISK",
      value: "87",
      trend: "+5%",
      trendUp: true,
      icon: Shield,
      color: C.red,
    },
    {
      label: "ACTIVE INCIDENTS",
      value: "23",
      trend: "+3",
      trendUp: true,
      icon: AlertTriangle,
      color: C.warning,
    },
    {
      label: "CRITICAL ASSETS",
      value: "142",
      trend: "0%",
      trendUp: false,
      icon: Server,
      color: C.cyan,
    },
    {
      label: "MEAN TIME TO RESPOND",
      value: "1.4s",
      trend: "AUTO",
      trendUp: false,
      icon: Clock,
      color: C.green,
    },
    {
      label: "GLOBAL THREAT LEVEL",
      value: "ELEVATED",
      trend: "HIGH",
      trendUp: true,
      icon: Activity,
      color: C.red,
    },
  ];

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
      {kpis.map((kpi, index) => {
        const Icon = kpi.icon;
        return (
          <div
            key={index}
            style={{
              background: C.card,
              border: `1px solid ${C.border}`,
              borderRadius: 8,
              padding: 12,
            }}
          >
            <div className="flex items-start justify-between mb-2">
              <div
                style={{
                  background: kpi.color + "18",
                  border: `1px solid ${kpi.color}45`,
                  color: kpi.color,
                }}
                className="p-1.5 rounded"
              >
                <Icon className="w-4 h-4" />
              </div>
              <span
                style={{
                  color: kpi.trendUp ? C.red : C.green,
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: 10,
                  fontWeight: 700,
                }}
              >
                {kpi.trend}
              </span>
            </div>
            <div
              style={{
                color: kpi.color,
                fontSize: 22,
                fontWeight: 700,
                fontFamily: "'JetBrains Mono', monospace",
                lineHeight: 1.1,
              }}
            >
              {kpi.value}
            </div>
            <div
              style={{
                color: C.muted,
                fontSize: 9.5,
                letterSpacing: 1,
                fontWeight: 700,
                marginTop: 4,
              }}
            >
              {kpi.label}
            </div>
          </div>
        );
      })}
    </div>
  );
}

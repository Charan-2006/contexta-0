"use client";

import { AlertCircle, AlertTriangle, ChevronRight } from "lucide-react";

interface AlertFeedProps {
  onViewAll?: () => void;
}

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
};

export default function AlertFeed({ onViewAll }: AlertFeedProps) {
  const alerts = [
    { type: "critical", message: "Ransomware signature flagged on FIN-SRV-01", time: "2m ago", icon: AlertCircle },
    { type: "high", message: "SSH Brute force attempt blocked on VPN-GW", time: "5m ago", icon: AlertTriangle },
  ];

  const getAlertColor = (type: string) => {
    switch (type) {
      case "critical":
        return C.red;
      case "high":
        return C.warning;
      default:
        return C.cyan;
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
        <h3 style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1 }} className="uppercase font-mono">
          REAL-TIME ALERT STREAM
        </h3>
        <span className="flex items-center gap-1.5 text-[10px] text-emerald-400 font-mono font-bold">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          LIVE
        </span>
      </div>

      <div className="space-y-2">
        {alerts.map((alert, index) => {
          const color = getAlertColor(alert.type);
          const Icon = alert.icon;
          return (
            <div
              key={index}
              style={{
                background: C.surface,
                borderLeft: `3px solid ${color}`,
                borderTop: `1px solid ${C.border}`,
                borderRight: `1px solid ${C.border}`,
                borderBottom: `1px solid ${C.border}`,
                borderRadius: "0 6px 6px 0",
              }}
              className="p-2.5 hover:brightness-110 transition cursor-pointer font-sans"
            >
              <div className="flex items-start space-x-2">
                <Icon className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" style={{ color }} />
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-white font-medium truncate">{alert.message}</p>
                  <p className="text-[10px] text-slate-500 font-mono mt-0.5">{alert.time}</p>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <button
        onClick={onViewAll}
        style={{
          color: C.accent,
          borderTop: `1px solid ${C.border}`,
        }}
        className="w-full mt-3 pt-2 flex items-center justify-center space-x-1 text-xs font-mono font-semibold hover:brightness-125 transition"
      >
        <span>EXPAND ALERT INVENTORY</span>
        <ChevronRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

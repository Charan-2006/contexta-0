"use client";

import { Play, Shield, ChevronRight } from "lucide-react";

interface RecommendedActionsProps {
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

export default function RecommendedActions({ onViewAll }: RecommendedActionsProps) {
  const actions = [
    { label: "Execute Malware Containment Playbook", icon: Play, priority: "critical" },
    { label: "Isolate High-Risk Kubernetes Hosts (2)", icon: Shield, priority: "critical" },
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
      <div className="flex items-center justify-between mb-3">
        <h3 style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1 }} className="uppercase font-mono">
          RECOMMENDED PLAYBOOK DISPATCH
        </h3>
        <span
          style={{
            background: "rgba(239,68,68,0.15)",
            border: "1px solid rgba(239,68,68,0.45)",
            color: "#EF4444",
          }}
          className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase"
        >
          SOAR ACTIVE
        </span>
      </div>

      <div className="space-y-2">
        {actions.map((action, index) => {
          const Icon = action.icon;
          return (
            <div
              key={index}
              style={{
                background: C.surface,
                borderLeft: `3px solid ${C.red}`,
                borderTop: `1px solid ${C.border}`,
                borderRight: `1px solid ${C.border}`,
                borderBottom: `1px solid ${C.border}`,
                borderRadius: "0 6px 6px 0",
              }}
              className="p-2.5 flex items-center justify-between gap-2 hover:brightness-110 transition cursor-pointer font-mono"
            >
              <div className="flex items-center space-x-2 min-w-0">
                <Icon className="w-3.5 h-3.5 text-red-400 flex-shrink-0" />
                <span className="text-xs text-white font-medium truncate font-sans">{action.label}</span>
              </div>
              <span
                style={{
                  background: `${C.accent}15`,
                  border: `1px solid ${C.accent}45`,
                  color: C.accent,
                }}
                className="px-2 py-0.5 rounded text-[10px] font-mono shrink-0 font-bold"
              >
                DISPATCH
              </span>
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
        <span>ACCESS FULL PLAYBOOK SUITE</span>
        <ChevronRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

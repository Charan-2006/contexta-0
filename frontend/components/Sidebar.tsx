"use client";

import { Home, ShieldAlert, Zap, Server, BarChart3, Settings, Shield, AlertCircle, CheckSquare } from "lucide-react";

interface SidebarProps {
  activeView: string;
  setActiveView: (view: string) => void;
}

const C = {
  surface: "#0B1224",
  border: "rgba(99,102,241,0.25)",
  muted: "#9FB2D4",
  accent: "#22D3EE",
};

export default function Sidebar({ activeView, setActiveView }: SidebarProps) {
  const menuItems = [
    { id: "overview", label: "SOC Overview", icon: Home },
    { id: "risks", label: "Top Risks", icon: ShieldAlert },
    { id: "alerts", label: "Alerts Stream", icon: AlertCircle },
    { id: "actions", label: "Response Actions", icon: CheckSquare },
    { id: "simulator", label: "Attack Simulator", icon: Zap },
    { id: "assets", label: "Asset Inventory", icon: Server },
    { id: "reports", label: "Reports & Intel", icon: BarChart3 },
    { id: "executive", label: "Executive View", icon: Shield },
    { id: "settings", label: "Settings", icon: Settings },
  ];

  return (
    <aside
      style={{
        background: C.surface,
        borderRight: `1px solid ${C.border}`,
      }}
      className="fixed left-0 top-16 w-60 h-[calc(100vh-4rem)] overflow-y-auto font-mono text-xs z-40"
    >
      <nav className="p-3 space-y-1">
        {menuItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;

          return (
            <button
              key={item.id}
              onClick={() => setActiveView(item.id)}
              style={{
                background: isActive ? "rgba(34,211,238,0.12)" : "transparent",
                borderLeft: isActive ? `2px solid ${C.accent}` : "2px solid transparent",
                color: isActive ? "#ffffff" : C.muted,
              }}
              className="w-full flex items-center space-x-2.5 px-3 py-2.5 rounded-r transition-all text-left uppercase tracking-wider"
            >
              <Icon className="w-4 h-4" style={{ color: isActive ? C.accent : C.muted }} />
              <span className="font-semibold text-xs">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </aside>
  );
}

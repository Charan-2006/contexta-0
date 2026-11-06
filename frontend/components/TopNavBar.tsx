"use client";

import { Search, Bell, User, ChevronDown, Shield } from "lucide-react";

const C = {
  surface: "#0B1224",
  card: "#121A33",
  border: "rgba(99,102,241,0.25)",
  muted: "#9FB2D4",
  accent: "#22D3EE",
  red: "#EF4444",
};

export default function TopNavBar() {
  return (
    <nav
      style={{
        background: C.surface,
        borderBottom: `1px solid ${C.border}`,
      }}
      className="fixed top-0 left-0 right-0 h-14 z-50 shadow-md font-mono text-xs"
    >
      <div className="flex items-center justify-between h-full px-5">
        {/* Logo */}
        <div className="flex items-center space-x-2.5">
          <div
            style={{
              background: "rgba(34,211,238,0.15)",
              border: "1px solid rgba(34,211,238,0.45)",
            }}
            className="w-7 h-7 rounded flex items-center justify-center text-cyan-400"
          >
            <Shield className="w-4 h-4" />
          </div>
          <span className="text-sm font-bold text-white tracking-widest uppercase">
            CONTEXTA SOC
          </span>
        </div>

        {/* Search Bar */}
        <div className="flex-1 max-w-xl mx-6">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-slate-500 w-3.5 h-3.5" />
            <input
              type="text"
              placeholder="Search CVE / Hostname / IP / Threat vector..."
              style={{
                background: C.card,
                borderColor: C.border,
                color: "#E6EDF8",
              }}
              className="w-full pl-9 pr-3 py-1.5 border rounded focus:outline-none focus:border-cyan-400 text-xs font-mono transition"
            />
          </div>
        </div>

        {/* Right Section */}
        <div className="flex items-center space-x-3">
          {/* Notifications */}
          <button
            style={{ background: C.card, border: `1px solid ${C.border}` }}
            className="relative p-1.5 rounded hover:border-cyan-400 transition"
          >
            <Bell className="w-4 h-4 text-slate-400" />
            <span
              style={{ background: C.red }}
              className="absolute -top-1 -right-1 w-3.5 h-3.5 text-white text-[9px] rounded-full flex items-center justify-center font-bold"
            >
              3
            </span>
          </button>

          {/* User Profile */}
          <div
            style={{ background: C.card, border: `1px solid ${C.border}` }}
            className="flex items-center space-x-2 px-2.5 py-1.5 rounded cursor-pointer hover:border-cyan-400 transition"
          >
            <div className="w-5 h-5 rounded-full bg-cyan-500/20 text-cyan-400 flex items-center justify-center font-bold text-[10px]">
              O
            </div>
            <span className="text-xs text-white font-medium">Operator</span>
            <ChevronDown className="w-3 h-3 text-slate-500" />
          </div>
        </div>
      </div>
    </nav>
  );
}

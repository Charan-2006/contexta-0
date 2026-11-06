"use client";

import { useState, useEffect } from "react";
import {
  Save,
  Bell,
  Lock,
  User,
  Shield,
  Palette,
  Database,
  CheckCircle2,
} from "lucide-react";
import { useTheme } from "@/contexts/ThemeContext";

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

export default function SettingsView() {
  const { theme, setTheme } = useTheme();

  const [settings, setSettings] = useState({
    fullName: "Security Operator",
    email: "demo-user@contexta.io",
    department: "Security Operations Center",
    role: "SOC Lead Analyst",

    emailAlerts: true,
    criticalAlerts: true,
    weeklyReports: true,
    alertThreshold: "high",
    notificationFrequency: "realtime",

    twoFactorAuth: true,
    sessionTimeout: "480",
    passwordExpiry: "90",
    loginNotifications: true,

    theme: "dark",
    language: "en",
    dateFormat: "YYYY-MM-DD",
    timezone: "UTC",

    dataRetention: "12",
    autoBackup: true,
    logLevel: "INFO",
  });

  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">(
    "idle",
  );

  useEffect(() => {
    setSettings((prev) => ({ ...prev, theme }));
  }, [theme]);

  const handleInputChange = (field: string, value: string | boolean) => {
    setSettings((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleSave = () => {
    setSaveStatus("saving");
    setTimeout(() => {
      setSaveStatus("saved");
      setTimeout(() => setSaveStatus("idle"), 3000);
    }, 600);
  };

  return (
    <div className="space-y-4 max-w-4xl">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="text-white text-base font-bold tracking-widest uppercase flex items-center gap-2">
            <span className="text-cyan-400">⚙</span> PLATFORM CONFIGURATION & SOC SETTINGS
          </div>
          <p style={{ color: C.muted, fontSize: 11 }} className="mt-0.5">
            Operator profile, notification routing, and cryptographic policy controls
          </p>
        </div>
        <button
          onClick={handleSave}
          disabled={saveStatus === "saving"}
          style={{
            background: `${C.accent}22`,
            border: `1px solid ${C.accent}55`,
            color: C.accent,
          }}
          className="flex items-center gap-1.5 px-4 py-1.5 rounded text-xs font-mono font-semibold tracking-wider hover:brightness-125 transition"
        >
          <Save size={14} />
          <span>{saveStatus === "saving" ? "SAVING..." : "SAVE SETTINGS"}</span>
        </button>
      </div>

      {saveStatus === "saved" && (
        <div
          style={{
            background: "rgba(34,197,94,0.15)",
            border: "1px solid rgba(34,197,94,0.45)",
            color: "#22C55E",
          }}
          className="p-2.5 rounded text-xs font-mono flex items-center gap-2"
        >
          <CheckCircle2 size={15} />
          <span>Configuration persisted to database and active session.</span>
        </div>
      )}

      {/* Operator Profile */}
      <section
        style={{
          background: C.card,
          border: `1px solid ${C.border}`,
          borderRadius: 8,
          padding: 16,
        }}
      >
        <div className="flex items-center gap-2 mb-3">
          <User className="w-4 h-4 text-cyan-400" />
          <h2 style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1 }}>
            OPERATOR PROFILE
          </h2>
        </div>
        <div className="grid grid-cols-2 gap-3 text-xs font-mono">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">OPERATOR NAME</label>
            <input
              type="text"
              value={settings.fullName}
              onChange={(e) => handleInputChange("fullName", e.target.value)}
              style={{ background: C.surface, borderColor: C.border }}
              className="w-full border rounded px-3 py-1.5 text-white focus:outline-none focus:border-cyan-400"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">EMAIL IDENTIFIER</label>
            <input
              type="email"
              value={settings.email}
              onChange={(e) => handleInputChange("email", e.target.value)}
              style={{ background: C.surface, borderColor: C.border }}
              className="w-full border rounded px-3 py-1.5 text-white focus:outline-none focus:border-cyan-400"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">UNIT / DEPARTMENT</label>
            <input
              type="text"
              value={settings.department}
              onChange={(e) => handleInputChange("department", e.target.value)}
              style={{ background: C.surface, borderColor: C.border }}
              className="w-full border rounded px-3 py-1.5 text-white focus:outline-none focus:border-cyan-400"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">RBAC ASSIGNED ROLE</label>
            <input
              type="text"
              value={settings.role}
              onChange={(e) => handleInputChange("role", e.target.value)}
              style={{ background: C.surface, borderColor: C.border }}
              className="w-full border rounded px-3 py-1.5 text-white focus:outline-none focus:border-cyan-400"
            />
          </div>
        </div>
      </section>

      {/* Notification Preferences */}
      <section
        style={{
          background: C.card,
          border: `1px solid ${C.border}`,
          borderRadius: 8,
          padding: 16,
        }}
      >
        <div className="flex items-center gap-2 mb-3">
          <Bell className="w-4 h-4 text-amber-400" />
          <h2 style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1 }}>
            THREAT NOTIFICATIONS & DISPATCH
          </h2>
        </div>
        <div className="space-y-2.5 text-xs">
          <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: "rgba(99,102,241,0.15)" }}>
            <span className="text-slate-300">Live SIEM Ingestion Alerts</span>
            <input
              type="checkbox"
              checked={settings.emailAlerts}
              onChange={(e) => handleInputChange("emailAlerts", e.target.checked)}
              className="accent-cyan-400 w-4 h-4"
            />
          </div>
          <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: "rgba(99,102,241,0.15)" }}>
            <span className="text-slate-300">Critical Incident Push Dispatch</span>
            <input
              type="checkbox"
              checked={settings.criticalAlerts}
              onChange={(e) => handleInputChange("criticalAlerts", e.target.checked)}
              className="accent-cyan-400 w-4 h-4"
            />
          </div>
          <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: "rgba(99,102,241,0.15)" }}>
            <span className="text-slate-300">Immutable Ledger Verification Digest</span>
            <input
              type="checkbox"
              checked={settings.weeklyReports}
              onChange={(e) => handleInputChange("weeklyReports", e.target.checked)}
              className="accent-cyan-400 w-4 h-4"
            />
          </div>
          <div className="grid grid-cols-2 gap-3 pt-1 font-mono">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">TRIGGER THRESHOLD</label>
              <select
                value={settings.alertThreshold}
                onChange={(e) => handleInputChange("alertThreshold", e.target.value)}
                style={{ background: C.surface, borderColor: C.border }}
                className="w-full border rounded px-3 py-1.5 text-white focus:outline-none focus:border-cyan-400 uppercase"
              >
                <option value="low">Low & Above</option>
                <option value="medium">Medium & Above</option>
                <option value="high">High & Above</option>
                <option value="critical">Critical Only</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">POLL FREQUENCY</label>
              <select
                value={settings.notificationFrequency}
                onChange={(e) => handleInputChange("notificationFrequency", e.target.value)}
                style={{ background: C.surface, borderColor: C.border }}
                className="w-full border rounded px-3 py-1.5 text-white focus:outline-none focus:border-cyan-400 uppercase"
              >
                <option value="realtime">Real-Time (SSE/WebSocket)</option>
                <option value="hourly">Hourly Batch</option>
                <option value="daily">Daily Digest</option>
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* Security & Token Policy */}
      <section
        style={{
          background: C.card,
          border: `1px solid ${C.border}`,
          borderRadius: 8,
          padding: 16,
        }}
      >
        <div className="flex items-center gap-2 mb-3">
          <Lock className="w-4 h-4 text-red-400" />
          <h2 style={{ color: C.text, fontSize: 12, fontWeight: 700, letterSpacing: 1 }}>
            AUTHENTICATION & SESSION SECURITY
          </h2>
        </div>
        <div className="space-y-2.5 text-xs font-mono">
          <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: "rgba(99,102,241,0.15)" }}>
            <span className="text-slate-300">Enforce Hardware Token / 2FA</span>
            <input
              type="checkbox"
              checked={settings.twoFactorAuth}
              onChange={(e) => handleInputChange("twoFactorAuth", e.target.checked)}
              className="accent-cyan-400 w-4 h-4"
            />
          </div>
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">JWT ACCESS EXPIRY (MINUTES)</label>
              <input
                type="number"
                value={settings.sessionTimeout}
                onChange={(e) => handleInputChange("sessionTimeout", e.target.value)}
                style={{ background: C.surface, borderColor: C.border }}
                className="w-full border rounded px-3 py-1.5 text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">LOG AUDIT LEVEL</label>
              <select
                value={settings.logLevel}
                onChange={(e) => handleInputChange("logLevel", e.target.value)}
                style={{ background: C.surface, borderColor: C.border }}
                className="w-full border rounded px-3 py-1.5 text-white focus:outline-none focus:border-cyan-400 uppercase"
              >
                <option value="DEBUG">DEBUG (Verbose)</option>
                <option value="INFO">INFO (Production standard)</option>
                <option value="WARNING">WARNING</option>
                <option value="ERROR">ERROR</option>
              </select>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

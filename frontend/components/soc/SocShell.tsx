"use client";

import type { ReactNode } from "react";
import type { MlHealth, User } from "@/lib/api";
import { Badge, ErrorNote, MiniBar, Pulse } from "./SocPrimitives";
import { C, type FeedStatus, type NavItem, type NavTabId } from "./types";

interface SocShellProps {
  navItems: NavItem[];
  page: NavTabId;
  onSelectPage: (id: NavTabId) => void;
  activeThreats: number;
  critCount: number;
  bwvsScore: number | null;
  feed: FeedStatus;
  mlHealthError: string | null;
  running: boolean;
  onToggleRunning: () => void;
  mlHealth: MlHealth | null;
  mlStatusColor: string;
  currentUser: User | null;
  onLogout: () => void;
  onRetryFeed: () => void;
  children: ReactNode;
}

export default function SocShell({
  navItems,
  page,
  onSelectPage,
  activeThreats,
  critCount,
  bwvsScore,
  feed,
  mlHealthError,
  running,
  onToggleRunning,
  mlHealth,
  mlStatusColor,
  currentUser,
  onLogout,
  onRetryFeed,
  children,
}: SocShellProps) {
  // Derived from what this dashboard can actually reach, not a fixed label.
  const mlDown = Boolean(mlHealthError) || (mlHealth !== null && mlHealth.status !== "HEALTHY");
  const [statusText, statusColor, statusDetail] = !feed.loaded
    ? ["CONNECTING…", C.muted, "Waiting for the first response"]
    : feed.failed.length > 0
      ? [`${feed.failed.length} DATA FEED${feed.failed.length > 1 ? "S" : ""} DOWN`, C.red, `Unavailable: ${feed.failed.join(", ")}`]
      : mlDown
        ? ["ML SERVICE DEGRADED", C.warning, mlHealthError || `ML status: ${mlHealth?.status}`]
        : ["ALL DATA FEEDS LIVE", C.green, "Every dashboard endpoint answered the last refresh"];
  const bwvsColor = bwvsScore === null ? C.muted : bwvsScore >= 7 ? C.red : C.yellow;

  return (
    <div
      style={{
        display: "flex",
        height: "100vh",
        background: C.bg,
        color: C.text,
        fontFamily: "'Inter','Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif",
        fontSize: 13,
        overflow: "hidden",
      }}
    >
      <style>{`
        @keyframes ctxPing{0%{transform:scale(1);opacity:0.4}100%{transform:scale(2.8);opacity:0}}
        @keyframes ctxFade{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}
        @keyframes ctxDotBounce{0%,80%,100%{transform:scale(0.4);opacity:0.3}40%{transform:scale(1);opacity:1}}
        @keyframes ctxPulse{0%,100%{opacity:0.5}50%{opacity:1}}
        @keyframes ctxScan{0%{top:-5%}100%{top:105%}}
        ::-webkit-scrollbar{width:3px;background:transparent}
        ::-webkit-scrollbar-thumb{background:rgba(99,102,241,0.45);border-radius:2px}
        .ctx-nav:hover{background:#0f0f22!important;color:#fff!important}
        .ctx-row:hover{background:#0d0d20!important;cursor:pointer}
        .ctx-card-hover{transition:all 0.3s cubic-bezier(0.4, 0, 0.2, 1)}
        .ctx-card-hover:hover{border-color:rgba(34,211,238,0.6)!important;filter:brightness(1.06);transform:translateY(-4px);box-shadow:0 12px 24px rgba(0,0,0,0.5), 0 0 20px rgba(34,211,238,0.1)!important;transition:all 0.3s cubic-bezier(0.4, 0, 0.2, 1);z-index:10}
      `}</style>

      {/* SIDEBAR */}
      <div
        style={{
          width: 220,
          background: C.surface,
          borderRight: `1px solid ${C.border}`,
          display: "flex",
          flexDirection: "column",
          flexShrink: 0,
        }}
      >
        <div style={{ padding: "20px 16px 16px", borderBottom: `1px solid ${C.border}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
            <div
              style={{
                width: 32,
                height: 32,
                background: `linear-gradient(135deg,${C.accent},${C.purple})`,
                borderRadius: 8,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 16,
              }}
            >
              ⬡
            </div>
            <div>
              <div style={{ color: "#fff", fontWeight: 700, fontSize: 15, letterSpacing: 2 }}>CONTEXTA</div>
              <div style={{ color: C.muted, fontSize: 9, letterSpacing: 1 }}>ENTERPRISE SOC</div>
            </div>
          </div>
          <div title={statusDetail} style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 10 }}>
            <Pulse color={statusColor} />
            <span data-testid="system-status" style={{ color: statusColor, fontSize: 10, letterSpacing: 1 }}>{statusText}</span>
          </div>
        </div>

        <nav style={{ flex: 1, padding: "8px 0", overflowY: "auto" }}>
          {navItems.map((n) => (
            <button
              key={n.id}
              className="ctx-nav"
              onClick={() => onSelectPage(n.id)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                width: "100%",
                padding: "10px 16px",
                background: page === n.id ? `${C.accent}11` : "none",
                border: "none",
                borderLeft: page === n.id ? `2px solid ${C.accent}` : "2px solid transparent",
                color: page === n.id ? "#fff" : C.muted,
                cursor: "pointer",
                textAlign: "left",
                fontSize: 12,
                letterSpacing: 1,
                transition: "all 0.15s",
              }}
            >
              <span
                style={{
                  fontSize: 14,
                  color: page === n.id ? C.accent : C.muted,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 16,
                  height: 16,
                  flexShrink: 0,
                }}
              >
                {n.icon}
              </span>
              {n.label}
            </button>
          ))}
        </nav>

        <div style={{ padding: 16, borderTop: `1px solid ${C.border}` }}>
          <div style={{ marginBottom: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 3 }}>
              <span style={{ color: C.muted, fontSize: 10 }}>Threat Load</span>
              <span style={{ color: C.red, fontSize: 10 }}>{activeThreats} active</span>
            </div>
            <MiniBar value={activeThreats} max={50} color={C.red} />
          </div>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 3 }}>
              <span style={{ color: C.muted, fontSize: 10 }}>BWVS Risk</span>
              <span style={{ color: bwvsColor, fontSize: 10 }}>{bwvsScore === null ? "no scores" : `${bwvsScore}/10`}</span>
            </div>
            <MiniBar value={bwvsScore ?? 0} max={10} color={bwvsColor} />
          </div>
          <button
            onClick={onToggleRunning}
            style={{
              marginTop: 12,
              width: "100%",
              background: "none",
              border: `1px solid ${running ? C.red : C.green}`,
              borderRadius: 4,
              color: running ? C.red : C.green,
              padding: "5px 0",
              fontSize: 10,
              letterSpacing: 2,
              cursor: "pointer",
              fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
            }}
          >
            {running ? "■ PAUSE FEED" : "▶ RESUME FEED"}
          </button>
        </div>
      </div>

      {/* MAIN CONTENT */}
      <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column" }}>
        <div
          style={{
            background: C.surface,
            borderBottom: `1px solid ${C.border}`,
            padding: "10px 24px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexShrink: 0,
            position: "sticky",
            top: 0,
            zIndex: 50,
          }}
        >
          <div>
            <div style={{ color: "#fff", fontSize: 14, fontWeight: 700, letterSpacing: 2 }}>
              {navItems.find((n) => n.id === page)?.label.toUpperCase()}
            </div>
            <div style={{ color: C.muted, fontSize: 10 }}>{new Date().toLocaleString()} · CONTEXTA</div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {critCount > 0 && <Badge label={`${critCount} CRITICAL`} color={C.red} />}
            {bwvsScore !== null && <Badge label={`BWVS ${bwvsScore}`} color={bwvsColor} />}
            <Badge label={mlHealthError ? "ML UNREACHABLE" : mlHealth ? `ML ${mlHealth.status}` : "ML CHECK"} color={mlStatusColor} />
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                marginLeft: 8,
                paddingLeft: 8,
                borderLeft: `1px solid ${C.border}`,
              }}
            >
              <span style={{ color: C.text, fontSize: 11, fontFamily: "monospace", fontWeight: 600 }}>
                {currentUser ? currentUser.full_name || currentUser.username : "Not authenticated"}
              </span>
              {currentUser?.role && (
                <Badge
                  label={currentUser.role.toUpperCase()}
                  color={currentUser.role.toLowerCase() === "admin" ? C.purple : C.cyan}
                />
              )}
              <button
                onClick={onLogout}
                style={{
                  background: "rgba(239,68,68,0.15)",
                  border: "1px solid rgba(239,68,68,0.4)",
                  color: "#EF4444",
                  borderRadius: 4,
                  padding: "4px 8px",
                  fontSize: 10,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                LOGOUT
              </button>
            </div>
          </div>
        </div>

        <div style={{ padding: 24, flex: 1, animation: "ctxFade 0.3s ease" }} key={page}>
          {feed.error && (
            <div style={{ marginBottom: 16 }}>
              <ErrorNote message={`${feed.error} Showing the last data received for: ${feed.failed.join(", ")}.`} onRetry={onRetryFeed} />
            </div>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}

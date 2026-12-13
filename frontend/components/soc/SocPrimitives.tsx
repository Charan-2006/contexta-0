"use client";

import type { CSSProperties, ReactNode } from "react";
import { C, clamp } from "./types";

interface CardProps {
  children: ReactNode;
  style?: CSSProperties;
  glow?: string;
  className?: string;
}

export function Card({ children, style = {}, glow, className = "ctx-card-hover" }: CardProps) {
  return (
    <div
      className={className}
      style={{
        background: C.card,
        border: `1px solid ${glow ? `${glow}44` : C.border}`,
        borderRadius: 8,
        padding: 16,
        boxShadow: glow ? "0 0 10px rgba(34,211,238,0.15)" : "none",
        transition: "all 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export function Label({ children, color = C.muted }: { children: ReactNode; color?: string }) {
  return (
    <div style={{ color, fontSize: 10, letterSpacing: 2, fontWeight: 700, marginBottom: 6 }}>
      {children}
    </div>
  );
}

export function Badge({ label, color }: { label: string; color: string }) {
  return (
    <span
      style={{
        background: `${color}22`,
        color,
        border: `1px solid ${color}55`,
        borderRadius: 3,
        padding: "2px 7px",
        fontSize: 10,
        display: "inline-flex",
        width: "fit-content",
        justifySelf: "start",
        alignSelf: "center",
        fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
        fontWeight: 700,
        letterSpacing: 1,
      }}
    >
      {label}
    </span>
  );
}

export function MiniBar({
  value,
  max = 10,
  color = C.accent,
  height = 5,
}: {
  value: number;
  max?: number;
  color?: string;
  height?: number;
}) {
  return (
    <div style={{ background: C.dim, borderRadius: 3, height, overflow: "hidden" }}>
      <div
        style={{
          width: `${Math.min((value / max) * 100, 100)}%`,
          height: "100%",
          background: color,
          borderRadius: 3,
          transition: "width 0.5s",
        }}
      />
    </div>
  );
}

export function Pulse({ color }: { color: string }) {
  return (
    <span style={{ position: "relative", display: "inline-block", width: 8, height: 8, flexShrink: 0 }}>
      <span
        style={{
          position: "absolute",
          inset: 0,
          borderRadius: "50%",
          background: color,
          opacity: 0.3,
          animation: "ctxPing 2s ease-out infinite",
        }}
      />
      <span style={{ position: "absolute", inset: 1, borderRadius: "50%", background: color }} />
    </span>
  );
}

export function StatBox({
  label,
  value,
  sub,
  color = C.accent,
  labelColor = C.muted,
  subColor = C.muted,
}: {
  label: string;
  value: string | number;
  sub?: string;
  color?: string;
  labelColor?: string;
  subColor?: string;
}) {
  return (
    <Card style={{ flex: 1, minWidth: 120 }}>
      <Label color={labelColor}>{label}</Label>
      <div
        style={{
          color,
          fontSize: 28,
          fontWeight: 700,
          fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
          lineHeight: 1,
        }}
      >
        {value}
      </div>
      {sub && <div style={{ color: subColor, fontSize: 11, marginTop: 4 }}>{sub}</div>}
    </Card>
  );
}

/** `value` is 0-100; null renders an empty ring labelled N/A. */
export function HealthRing({ value, color }: { value: number | null; color: string }) {
  const pct = clamp(value ?? 0, 0, 100) / 100;
  const cx = 42;
  const cy = 42;
  const r = 30;
  const c = 2 * Math.PI * r;
  const dash = c * pct;
  const gap = c - dash;

  return (
    <svg width="84" height="84" viewBox="0 0 84 84" style={{ display: "block" }}>
      <circle cx={cx} cy={cy} r={r} stroke={C.border2} strokeWidth="8" fill="none" />
      <circle
        cx={cx}
        cy={cy}
        r={r}
        stroke={color}
        strokeWidth="8"
        fill="none"
        strokeLinecap="round"
        strokeDasharray={`${dash} ${gap}`}
        transform={`rotate(-90 ${cx} ${cy})`}
        style={{ filter: `drop-shadow(0 0 8px ${color})` }}
      />
      <text
        x={cx}
        y={cy + 5}
        textAnchor="middle"
        fill={color}
        fontSize="14"
        fontWeight="700"
        fontFamily="'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace"
      >
        {value === null ? "N/A" : `${Math.round(value)}%`}
      </text>
    </svg>
  );
}

const BLOCK = { background: "rgba(127,147,184,0.18)", borderRadius: 4, animation: "ctxPulse 1.4s ease-in-out infinite" };

/** Placeholder rows shown while the first response is pending. */
export function SkeletonRows({ rows = 5, height = 22 }: { rows?: number; height?: number }) {
  return (
    <div role="status" aria-label="Loading" style={{ display: "flex", flexDirection: "column", gap: 8, padding: "8px 0" }}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} style={{ ...BLOCK, height, width: `${100 - (i % 3) * 8}%` }} />
      ))}
    </div>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div style={{ padding: "24px 12px", textAlign: "center" }}>
      <div style={{ color: C.muted, fontSize: 12, fontWeight: 600 }}>{title}</div>
      {hint && <div style={{ color: C.dim, fontSize: 11, marginTop: 4 }}>{hint}</div>}
    </div>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      style={{
        background: `${C.red}1A`, border: `1px solid ${C.red}55`, color: C.red, borderRadius: 6,
        padding: "8px 12px", fontSize: 11, display: "flex", justifyContent: "space-between", gap: 12,
      }}
    >
      <span>{message}</span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          style={{ background: "none", border: "none", color: C.red, cursor: "pointer", fontSize: 11, textDecoration: "underline" }}
        >
          Retry
        </button>
      )}
    </div>
  );
}

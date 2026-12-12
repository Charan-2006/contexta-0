"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { C, clamp, type AgentHealthItem } from "./types";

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

export function HealthRing({ value, color }: { value: number; color: string }) {
  const pct = clamp(value, 0, 100) / 100;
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
        {`${Math.round(value)}%`}
      </text>
    </svg>
  );
}

export function ThroughputSpark({ value }: { value: number }) {
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setPhase((p) => p + 1);
    }, 220);
    return () => clearInterval(timer);
  }, []);

  const bars = Array.from({ length: 28 }, (_, i) => {
    const base = 18 + (Math.sin((i + phase * 0.7) * 0.55) + 1) * 11;
    const ripple = (Math.cos(i * 0.85 - phase * 0.45) + 1) * 3;
    const scaled = base + ripple + Math.min(value, 80) * 0.16;
    return clamp(Math.round(scaled), 8, 40);
  });

  return (
    <div style={{ display: "flex", alignItems: "end", gap: 2, height: 44, overflow: "hidden" }}>
      {bars.map((h, i) => (
        <div
          key={i}
          style={{
            width: 4,
            height: h,
            borderRadius: 2,
            background: `linear-gradient(180deg, ${C.purple}, ${C.accent})`,
            boxShadow: `0 0 6px ${C.purple}55`,
            opacity: i > bars.length - 5 ? 1 : 0.82,
          }}
        />
      ))}
    </div>
  );
}

export function AgentHealthPlate({ agent }: { agent: AgentHealthItem }) {
  const statusColor =
    agent.health === "OPTIMAL" ? C.green : agent.health === "HEALTHY" ? C.warning : C.red;
  return (
    <div
      style={{
        background: `linear-gradient(135deg, ${C.surface}, ${C.card})`,
        border: `1px solid ${agent.color}44`,
        borderRadius: 10,
        padding: "10px 12px",
        boxShadow: `0 0 16px ${agent.color}1f`,
        position: "relative",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: `linear-gradient(120deg, transparent 0%, ${agent.color}0d 50%, transparent 100%)`,
          pointerEvents: "none",
        }}
      />
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 8,
          position: "relative",
        }}
      >
        <div style={{ color: agent.color, fontSize: 12, fontWeight: 600 }}>{agent.name}</div>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <Badge label={agent.health} color={statusColor} />
          <span
            style={{
              color: C.muted,
              fontSize: 10,
              fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
            }}
          >
            {agent.score}%
          </span>
        </div>
      </div>
      <div style={{ marginBottom: 7, position: "relative" }}>
        <MiniBar value={agent.score} max={100} color={agent.color} height={5} />
      </div>
      <div
        style={{
          color: C.dim,
          fontSize: 10,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
          position: "relative",
        }}
      >
        {agent.lastMsg}
      </div>
    </div>
  );
}

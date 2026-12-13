"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { twinApi, type SimulationResult } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { ErrorNote } from "@/components/soc/SocPrimitives";

export interface SimulationNode {
  id: string;
  name?: string;
  type?: string;
  criticality?: string;
  zone?: string;
}

/** The four scenarios POST /api/twin/simulate models. */
export const ATTACK_SCENARIOS = [
  { value: "ransomware", label: "Ransomware" },
  { value: "apt", label: "APT campaign" },
  { value: "insider", label: "Insider threat" },
  { value: "ddos", label: "DDoS" },
] as const;

const C = {
  surface: "#0B1224",
  card: "#121A33",
  border: "rgba(99,102,241,0.25)",
  border2: "rgba(99,102,241,0.35)",
  text: "#E6EDF8",
  muted: "#9FB2D4",
  accent: "#22D3EE",
  cyan: "#22D3EE",
  purple: "#A78BFA",
  green: "#10B981",
  red: "#EF4444",
  orange: "#F97316",
};
const MONO = "'JetBrains Mono', monospace";
const SELECT = {
  width: "100%", background: C.surface, color: C.text, border: `1px solid ${C.border}`,
  borderRadius: 4, padding: "8px 10px", fontSize: 11, outline: "none", fontFamily: MONO,
};

function NodeList({ label, ids, color, nameOf }: { label: string; ids: string[]; color: string; nameOf: (id: string) => string }) {
  if (ids.length === 0) return null;
  return (
    <div>
      <div style={{ color: C.muted, fontSize: 10, marginBottom: 4 }}>{label}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
        {ids.map((id) => (
          <span key={id} style={{ padding: "2px 6px", background: `${color}15`, color, border: `1px solid ${color}44`, borderRadius: 3, fontSize: 9, fontFamily: MONO }}>
            {nameOf(id)}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function SimulationPanel({ nodes }: { nodes: SimulationNode[] }) {
  const [entry, setEntry] = useState("");
  const [scenario, setScenario] = useState<string>(ATTACK_SCENARIOS[0].value);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (nodes.length > 0) setEntry((current) => (nodes.some((n) => n.id === current) ? current : nodes[0].id));
  }, [nodes]);

  const nameOf = (id: string) => nodes.find((n) => n.id === id)?.name || id;

  const runSimulation = async () => {
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      setResult(await twinApi.simulate({ attack_type: scenario, entry_point: entry }));
    } catch (err) {
      setError(errorText(err, "Simulation failed"));
    } finally {
      setRunning(false);
    }
  };

  const reached = Array.from(new Set(result?.blast_radius || []));
  const critical = reached.filter((id) => nodes.find((n) => n.id === id)?.criticality === "critical");
  const top = result?.paths_found?.[0];
  const disabled = running || !entry;

  return (
    <div className="ctx-card-hover" style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
      <div style={{ color: C.purple, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>SIMULATION CONTROLS</div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 16 }}>
        <div>
          <label htmlFor="sim-entry" style={{ display: "block", color: C.muted, fontSize: 10, marginBottom: 4 }}>Entry node</label>
          <select id="sim-entry" value={entry} onChange={(e) => setEntry(e.target.value)} disabled={nodes.length === 0} style={SELECT}>
            {nodes.length === 0 && <option value="">No topology nodes</option>}
            {nodes.map((n) => <option key={n.id} value={n.id}>{n.name || n.id}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="sim-type" style={{ display: "block", color: C.muted, fontSize: 10, marginBottom: 4 }}>Attack scenario</label>
          <select id="sim-type" value={scenario} onChange={(e) => setScenario(e.target.value)} style={SELECT}>
            {ATTACK_SCENARIOS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
        <button
          type="button"
          onClick={runSimulation}
          disabled={disabled}
          style={{
            width: "100%", background: `${C.accent}22`, color: C.accent, border: `1px solid ${C.accent}55`, padding: "8px 0",
            borderRadius: 4, display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
            cursor: disabled ? "not-allowed" : "pointer", opacity: entry ? 1 : 0.5, fontSize: 11, fontWeight: 700, letterSpacing: 1,
          }}
        >
          {running && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          {running ? "SIMULATING..." : "RUN SIMULATION"}
        </button>
      </div>

      {error && <ErrorNote message={error} />}

      {result && (
        <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {[
              { label: "REACHED", value: String(reached.length), color: C.cyan },
              { label: "HOPS", value: top ? String(top.path.length - 1) : "—", color: C.purple },
              { label: "CRITICAL", value: String(critical.length), color: C.orange },
              { label: "PATH RISK /10", value: top ? top.risk_score.toFixed(1) : "—", color: !top ? C.muted : top.risk_score >= 8 ? C.red : top.risk_score >= 5 ? C.orange : C.green },
            ].map((s) => (
              <div key={s.label} style={{ background: C.surface, padding: 10, borderRadius: 6, textAlign: "center", border: `1px solid ${C.border2}` }}>
                <div style={{ color: s.color, fontSize: 18, fontWeight: 700, fontFamily: MONO }}>{s.value}</div>
                <div style={{ color: C.muted, fontSize: 9, letterSpacing: 1, marginTop: 4 }}>{s.label}</div>
              </div>
            ))}
          </div>
          {!top && <div style={{ color: C.muted, fontSize: 11 }}>No path to a critical asset from this entry point.</div>}
          <NodeList label="Reachable nodes" ids={reached} color={C.cyan} nameOf={nameOf} />
          <NodeList label="Critical assets in reach" ids={critical} color={C.red} nameOf={nameOf} />
        </div>
      )}
    </div>
  );
}

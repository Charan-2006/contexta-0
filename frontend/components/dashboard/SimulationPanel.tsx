"use client";

import React, { useState, useEffect } from "react";
import { Loader2 } from "lucide-react";

interface TopologyNode {
  id: string;
  label: string;
  type?: string;
}

interface SimulationPanelResult {
  reachable_nodes: string[];
  hop_count: number;
  critical_assets: string[];
  risk_score: number;
  paths_found?: { path: string[]; risk_score: number; description?: string }[];
  blast_radius?: string[];
}

const SIMULATION_TYPES = [
  { value: "lateral_movement", label: "Lateral Movement" },
  { value: "attack_path", label: "Attack Path Discovery" },
  { value: "blast_radius", label: "Blast Radius" },
] as const;

const DEFAULT_NODES: TopologyNode[] = [
  { id: "external_firewall", label: "External Firewall", type: "firewall" },
  { id: "dmz_server", label: "DMZ Server", type: "server" },
  { id: "web_server", label: "Web Server", type: "server" },
  { id: "app_server", label: "App Server", type: "server" },
  { id: "db_server", label: "Database Server", type: "database" },
  { id: "file_server", label: "File Server", type: "server" },
  { id: "domain_controller", label: "Domain Controller", type: "critical" },
  { id: "backup_server", label: "Backup Server", type: "server" },
];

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
  purple: "#A78BFA",
  green: "#10B981",
  red: "#EF4444",
  orange: "#F97316",
  yellow: "#FBBF24"
};

export default function SimulationPanel() {
  const [nodes, setNodes] = useState<TopologyNode[]>(DEFAULT_NODES);
  const [selectedNode, setSelectedNode] = useState<string>("external_firewall");
  const [simType, setSimType] = useState<string>("lateral_movement");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<SimulationPanelResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const buildApiUrl = (path: string) => {
    const baseRaw = (process.env.NEXT_PUBLIC_API_BASE_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").trim();
    const base = baseRaw.replace(/\/+$/, "");
    const p = path.startsWith("/") ? path : `/${path}`;
    return `${base}${p}`;
  };

  useEffect(() => {
    const fetchTopology = async () => {
      try {
        const url = buildApiUrl("/api/v1/twin/topology");
        const res = await fetch(url);
        if (!res.ok) throw new Error(`${res.status}`);
        const data = await res.json();
        const fetched: TopologyNode[] = Array.isArray(data)
          ? data
          : data.nodes || data.topology || [];
        if (fetched.length > 0) setNodes(fetched);
      } catch {
        // Topology API unavailable — keep default nodes
      }
    };
    fetchTopology();
  }, []);

  const runSimulation = async () => {
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      const url = buildApiUrl("/api/v1/twin/simulate");
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attack_type: simType,
          entry_point: selectedNode,
        }),
      });
      if (!res.ok) throw new Error(`Simulation failed: ${res.status}`);
      const data = await res.json();

      setResult({
        reachable_nodes: data.blast_radius || data.reachable_nodes || [],
        hop_count: data.paths_found?.[0]?.path?.length
          ? data.paths_found[0].path.length - 1
          : 0,
        critical_assets: (data.blast_radius || []).filter(
          (n: string) =>
            n.includes("controller") || n.includes("db") || n.includes("backup")
        ),
        risk_score: data.paths_found?.[0]?.risk_score ?? 0,
        paths_found: data.paths_found,
        blast_radius: data.blast_radius,
      });
    } catch (err) {
      console.error("Simulation panel error:", err);
      setError("Simulation API unavailable. Using estimated demo data.");
      setResult({
        reachable_nodes: ["web_server", "app_server", "db_server", "file_server", "domain_controller"],
        hop_count: 4,
        critical_assets: ["db_server", "domain_controller"],
        risk_score: 8.7,
        paths_found: [
          {
            path: [selectedNode, "dmz_server", "web_server", "app_server", "db_server"],
            risk_score: 8.7,
            description: "Primary lateral movement path through web tier",
          },
        ],
        blast_radius: ["web_server", "app_server", "db_server", "file_server", "domain_controller"],
      });
    } finally {
      setRunning(false);
    }
  };

  const riskColor = (score: number) =>
    score >= 8 ? C.red : score >= 5 ? C.orange : C.green;

  return (
    <div className="ctx-card-hover" style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
      <div style={{ color: C.purple, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>
        SIMULATION CONTROLS
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 16 }}>
        <div>
          <label style={{ display: "block", color: C.muted, fontSize: 10, letterSpacing: 1, marginBottom: 4 }}>ENTRY NODE</label>
          <select
            value={selectedNode}
            onChange={(e) => setSelectedNode(e.target.value)}
            style={{ 
              width: "100%", background: C.surface, color: C.text, border: `1px solid ${C.border}`, 
              borderRadius: 4, padding: "8px 10px", fontSize: 11, outline: "none", fontFamily: "'JetBrains Mono', monospace" 
            }}
          >
            {nodes.map((n) => <option key={n.id} value={n.id}>{n.label || n.id}</option>)}
          </select>
        </div>

        <div>
          <label style={{ display: "block", color: C.muted, fontSize: 10, letterSpacing: 1, marginBottom: 4 }}>SIMULATION TYPE</label>
          <select
            value={simType}
            onChange={(e) => setSimType(e.target.value)}
            style={{ 
              width: "100%", background: C.surface, color: C.text, border: `1px solid ${C.border}`, 
              borderRadius: 4, padding: "8px 10px", fontSize: 11, outline: "none", fontFamily: "'JetBrains Mono', monospace" 
            }}
          >
            {SIMULATION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label.toUpperCase()}</option>)}
          </select>
        </div>

        <button
          onClick={runSimulation}
          disabled={running}
          style={{ 
            width: "100%", background: C.accent+"22", color: C.accent, border: `1px solid ${C.accent}55`, 
            padding: "8px 0", borderRadius: 4, display: "flex", alignItems: "center", justifyContent: "center", 
            gap: 8, cursor: running ? "not-allowed" : "pointer", fontSize: 11, fontWeight: 700, letterSpacing: 1 
          }}
        >
          {running && <Loader2 className="w-3.5 h-3.5" style={{ animation: "spin 1s linear infinite" }} />}
          {running ? "SIMULATING..." : "RUN SIMULATION"}
        </button>
      </div>

      {error && (
        <div style={{ color: C.yellow, fontSize: 10, marginBottom: 16, padding: "6px 10px", background: C.yellow+"15", border: `1px solid ${C.yellow}33`, borderRadius: 4 }}>
          {error}
        </div>
      )}

      {result && (
        <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ color: C.muted, fontSize: 10, fontWeight: 700, letterSpacing: 1 }}>SIMULATION RESULTS</div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <div style={{ background: C.surface, padding: 10, borderRadius: 6, textAlign: "center", border: `1px solid ${C.border2}` }}>
              <div style={{ color: C.cyan, fontSize: 18, fontWeight: 700, fontFamily: "'JetBrains Mono', monospace" }}>{result.reachable_nodes.length}</div>
              <div style={{ color: C.muted, fontSize: 9, letterSpacing: 1, marginTop: 4 }}>REACHED</div>
            </div>
            <div style={{ background: C.surface, padding: 10, borderRadius: 6, textAlign: "center", border: `1px solid ${C.border2}` }}>
              <div style={{ color: C.purple, fontSize: 18, fontWeight: 700, fontFamily: "'JetBrains Mono', monospace" }}>{result.hop_count}</div>
              <div style={{ color: C.muted, fontSize: 9, letterSpacing: 1, marginTop: 4 }}>HOPS</div>
            </div>
            <div style={{ background: C.surface, padding: 10, borderRadius: 6, textAlign: "center", border: `1px solid ${C.border2}` }}>
              <div style={{ color: C.orange, fontSize: 18, fontWeight: 700, fontFamily: "'JetBrains Mono', monospace" }}>{result.critical_assets.length}</div>
              <div style={{ color: C.muted, fontSize: 9, letterSpacing: 1, marginTop: 4 }}>CRITICAL</div>
            </div>
            <div style={{ background: C.surface, padding: 10, borderRadius: 6, textAlign: "center", border: `1px solid ${C.border2}` }}>
              <div style={{ color: riskColor(result.risk_score), fontSize: 18, fontWeight: 700, fontFamily: "'JetBrains Mono', monospace" }}>{result.risk_score.toFixed(1)}</div>
              <div style={{ color: C.muted, fontSize: 9, letterSpacing: 1, marginTop: 4 }}>RISK SCORE</div>
            </div>
          </div>

          {result.reachable_nodes.length > 0 && (
            <div>
              <div style={{ color: C.muted, fontSize: 10, marginBottom: 4 }}>Reachable Nodes:</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                {result.reachable_nodes.map((node) => (
                  <span key={node} style={{ padding: "2px 6px", background: C.cyan+"15", color: C.cyan, border: `1px solid ${C.cyan}44`, borderRadius: 3, fontSize: 9, fontFamily: "'JetBrains Mono', monospace" }}>
                    {node}
                  </span>
                ))}
              </div>
            </div>
          )}

          {result.critical_assets.length > 0 && (
            <div>
              <div style={{ color: C.muted, fontSize: 10, marginBottom: 4 }}>Critical Assets Compromised:</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                {result.critical_assets.map((asset) => (
                  <span key={asset} style={{ padding: "2px 6px", background: C.red+"15", color: C.red, border: `1px solid ${C.red}44`, borderRadius: 3, fontSize: 9, fontFamily: "'JetBrains Mono', monospace" }}>
                    {asset}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

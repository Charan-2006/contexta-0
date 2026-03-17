"use client";

import { useState, useEffect } from "react";
import { Play, Pause, RotateCcw, Target, Zap, Loader2, AlertCircle } from "lucide-react";
import { twinApi, type TwinStats, type SimulationResult } from "@/lib/api";
import SimulationPanel from "./dashboard/SimulationPanel";

const C = {
  surface: "#0B1224",
  card: "#121A33",
  bg: "rgba(0,0,0,0.35)",
  border: "rgba(99,102,241,0.25)",
  border2: "rgba(99,102,241,0.35)",
  text: "#E6EDF8",
  muted: "#9FB2D4",
  dim: "#7F93B8",
  accent: "#22D3EE",
  purple: "#A78BFA",
  green: "#10B981",
  red: "#EF4444",
  orange: "#F97316",
  yellow: "#FBBF24"
};

const Badge = ({ label, color }: { label: string; color: string }) => (
  <span style={{ 
    background: color + "15", 
    border: `1px solid ${color}40`, 
    color, 
    padding: "2px 6px", 
    borderRadius: 4, 
    fontSize: 9, 
    fontWeight: 700, 
    letterSpacing: 0.5, 
    whiteSpace: "nowrap",
    fontFamily: "'JetBrains Mono', monospace"
  }}>
    {label}
  </span>
);

export default function AttackSimulator() {
  const [twinStats, setTwinStats] = useState<TwinStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [simulating, setSimulating] = useState(false);
  const [simulationResult, setSimulationResult] = useState<SimulationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attackType, setAttackType] = useState<string>("ransomware");

  useEffect(() => {
    const fetchStats = async () => {
      try {
        setLoading(true);
        const stats = await twinApi.getStats();
        setTwinStats(stats);
        setError(null);
      } catch (err) {
        console.warn("Digital twin API unavailable:", err);
      } finally {
        setLoading(false);
      }
    };
    fetchStats();
  }, []);

  const runSimulation = async () => {
    try {
      setSimulating(true);
      setError(null);
      const result = await twinApi.simulate({
        attack_type: attackType,
        entry_point: "external_firewall",
      });
      setSimulationResult(result);
    } catch (err: unknown) {
      console.error("Simulation failed:", err);
      let errorMessage = "Simulation failed. Please ensure the backend is running.";
      if (err instanceof Error) errorMessage = err.message;
      setError(errorMessage);
    } finally {
      setSimulating(false);
    }
  };

  const resetSimulation = () => {
    setSimulationResult(null);
    setError(null);
  };

  const mitrePhases = [
    { id: 1, name: "Initial Access", techniques: 12, active: true },
    { id: 2, name: "Execution", techniques: 8, active: true },
    { id: 3, name: "Persistence", techniques: 15, active: false },
    { id: 4, name: "Privilege Escalation", techniques: 11, active: false },
    { id: 5, name: "Defense Evasion", techniques: 18, active: false },
    { id: 6, name: "Credential Access", techniques: 9, active: false },
    { id: 7, name: "Discovery", techniques: 14, active: false },
    { id: 8, name: "Lateral Movement", techniques: 7, active: false },
    { id: 9, name: "Collection", techniques: 10, active: false },
    { id: 10, name: "Exfiltration", techniques: 6, active: false },
  ];

  return (
    <div className="ctx-card-hover" style={{ display: "flex", flexDirection: "column", gap: 20, fontFamily: "Inter, sans-serif" }}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <h1 style={{ color: C.text, fontSize: 16, fontWeight: 700, margin: 0, letterSpacing: 1 }}>ATTACK PATH SIMULATOR</h1>
          {loading && <Loader2 className="w-4 h-4" style={{ color: C.muted, animation: "spin 1s linear infinite" }} />}
          {twinStats && <span style={{ color: C.muted, fontSize: 11, fontFamily: "'JetBrains Mono', monospace" }}>({twinStats.total_nodes} nodes, {twinStats.total_edges} edges)</span>}
        </div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <select
            value={attackType}
            onChange={(e) => setAttackType(e.target.value)}
            style={{ 
              background: C.surface, 
              color: C.text, 
              border: `1px solid ${C.border}`, 
              borderRadius: 4, 
              padding: "6px 12px", 
              fontSize: 11, 
              outline: "none", 
              fontFamily: "'JetBrains Mono', monospace",
              textTransform: "uppercase"
            }}
          >
            <option value="ransomware">Ransomware</option>
            <option value="apt">APT Campaign</option>
            <option value="insider">Insider Threat</option>
            <option value="ddos">DDoS</option>
          </select>
          <button
            onClick={runSimulation}
            disabled={simulating}
            style={{ 
              background: C.accent+"22", 
              color: C.accent, 
              border: `1px solid ${C.accent}55`, 
              padding: "6px 16px", 
              borderRadius: 4, 
              display: "flex", 
              alignItems: "center", 
              gap: 8, 
              cursor: simulating ? "not-allowed" : "pointer", 
              fontSize: 11, 
              fontWeight: 600, 
              letterSpacing: 1 
            }}
          >
            {simulating ? <Loader2 className="w-3.5 h-3.5" style={{ animation: "spin 1s linear infinite" }} /> : <Play className="w-3.5 h-3.5" />}
            {simulating ? "RUNNING..." : "START SIMULATION"}
          </button>
          <button
            onClick={resetSimulation}
            style={{ 
              background: C.surface, 
              color: C.muted, 
              border: `1px solid ${C.border}`, 
              padding: "6px 16px", 
              borderRadius: 4, 
              display: "flex", 
              alignItems: "center", 
              gap: 8, 
              cursor: "pointer", 
              fontSize: 11, 
              fontWeight: 600, 
              letterSpacing: 1 
            }}
          >
            <RotateCcw className="w-3.5 h-3.5" /> RESET
          </button>
        </div>
      </div>

      {error && (
        <div style={{ background: C.red+"15", border: `1px solid ${C.red}40`, color: C.red, padding: 12, borderRadius: 6, display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
          <AlertCircle className="w-4 h-4" /> {error}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 16 }}>
        {/* Graph Canvas */}
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16, boxShadow: `0 4px 20px ${C.bg}` }}>
          <div style={{ color: C.accent, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>VISUALIZATION CANVAS</div>
          <div style={{ background: C.surface, border: `1px dashed ${C.border2}`, borderRadius: 6, height: 420, padding: 16, overflowY: "auto" }}>
            {simulating ? (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", color: C.accent }}>
                <Loader2 className="w-10 h-10 mb-4" style={{ animation: "spin 1.5s linear infinite" }} />
                <div style={{ fontSize: 13, fontWeight: 600, letterSpacing: 1 }}>ANALYZING PATHS & BLAST RADIUS...</div>
              </div>
            ) : simulationResult && simulationResult.paths_found?.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 11, color: C.muted }}>
                  <Badge label={simulationResult.attack_type?.toUpperCase() || "UNKNOWN"} color={C.red} />
                  <span>Entry: <b style={{ color: C.text }}>{simulationResult.entry_point}</b></span>
                  {simulationResult.target && <span>→ Target: <b style={{ color: C.text }}>{simulationResult.target}</b></span>}
                </div>
                
                <div>
                  <div style={{ color: C.text, fontSize: 12, fontWeight: 600, marginBottom: 8, letterSpacing: 0.5 }}>
                    ATTACK PATHS FOUND ({simulationResult.paths_found.length})
                  </div>
                  {simulationResult.paths_found.slice(0, 5).map((pathInfo, idx) => (
                    <div key={idx} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: "10px 12px", marginBottom: 8 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                        <span style={{ color: C.muted, fontSize: 10, letterSpacing: 1 }}>PATH {idx + 1}</span>
                        <Badge 
                          label={`RISK: ${pathInfo.risk_score?.toFixed(1) || 'N/A'}`} 
                          color={pathInfo.risk_score >= 8 ? C.red : pathInfo.risk_score >= 5 ? C.orange : C.green} 
                        />
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, fontSize: 11, fontFamily: "'JetBrains Mono', monospace" }}>
                        {pathInfo.path?.map((node, nodeIdx) => (
                          <div key={nodeIdx} style={{ display: "flex", alignItems: "center" }}>
                            <span style={{ 
                              padding: "2px 6px", 
                              borderRadius: 4, 
                              background: nodeIdx === 0 ? C.red+"22" : nodeIdx === pathInfo.path.length - 1 ? C.purple+"22" : C.dim+"22",
                              color: nodeIdx === 0 ? C.red : nodeIdx === pathInfo.path.length - 1 ? C.purple : C.text,
                              border: `1px solid ${nodeIdx === 0 ? C.red : nodeIdx === pathInfo.path.length - 1 ? C.purple : C.dim}44`
                            }}>
                              {node}
                            </span>
                            {nodeIdx < pathInfo.path.length - 1 && <span style={{ color: C.dim, margin: "0 4px" }}>→</span>}
                          </div>
                        ))}
                      </div>
                      {pathInfo.description && <div style={{ color: C.muted, fontSize: 10, marginTop: 8, fontStyle: "italic" }}>{pathInfo.description}</div>}
                    </div>
                  ))}
                </div>

                {simulationResult.blast_radius && simulationResult.blast_radius.length > 0 && (
                  <div>
                    <div style={{ color: C.text, fontSize: 12, fontWeight: 600, marginBottom: 8, letterSpacing: 0.5 }}>
                      BLAST RADIUS ({simulationResult.blast_radius.length} ASSETS)
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {simulationResult.blast_radius.slice(0, 15).map((asset, idx) => (
                        <span key={idx} style={{ padding: "2px 6px", background: C.orange+"15", border: `1px solid ${C.orange}33`, color: C.orange, borderRadius: 4, fontSize: 10, fontFamily: "'JetBrains Mono', monospace" }}>
                          {asset}
                        </span>
                      ))}
                      {simulationResult.blast_radius.length > 15 && (
                        <span style={{ padding: "2px 6px", background: C.dim+"15", border: `1px solid ${C.dim}33`, color: C.dim, borderRadius: 4, fontSize: 10, fontFamily: "'JetBrains Mono', monospace" }}>
                          +{simulationResult.blast_radius.length - 15} MORE
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", color: C.dim }}>
                <Target className="w-12 h-12 mb-3" style={{ opacity: 0.5 }} />
                <div style={{ fontSize: 13, fontWeight: 600, letterSpacing: 1, color: C.muted }}>INTERACTIVE ATTACK GRAPH</div>
                <div style={{ fontSize: 11, marginTop: 4 }}>Click Start Simulation to map potential vectors</div>
              </div>
            )}
          </div>
        </div>

        {/* Right Stack */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
            <div style={{ color: C.purple, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>IMPACT ESTIMATION</div>
            {simulationResult ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: `1px solid ${C.border2}`, paddingBottom: 6 }}>
                  <span style={{ color: C.muted, fontSize: 11 }}>Risk Assessment</span>
                  <span style={{ color: C.red, fontSize: 13, fontWeight: 700, fontFamily: "'JetBrains Mono', monospace" }}>{simulationResult.risk_assessment || "CRITICAL"}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: `1px solid ${C.border2}`, paddingBottom: 6 }}>
                  <span style={{ color: C.muted, fontSize: 11 }}>Attack Paths</span>
                  <span style={{ color: C.text, fontSize: 13, fontWeight: 700, fontFamily: "'JetBrains Mono', monospace" }}>{simulationResult.paths_found?.length || 0}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: `1px solid ${C.border2}`, paddingBottom: 6 }}>
                  <span style={{ color: C.muted, fontSize: 11 }}>Blast Radius</span>
                  <span style={{ color: C.text, fontSize: 13, fontWeight: 700, fontFamily: "'JetBrains Mono', monospace" }}>{simulationResult.blast_radius?.length || 0}</span>
                </div>
                {simulationResult.recommendations && simulationResult.recommendations.length > 0 && (
                  <div style={{ marginTop: 4 }}>
                    <div style={{ color: C.text, fontSize: 11, marginBottom: 4 }}>Recommendations:</div>
                    <ul style={{ margin: 0, paddingLeft: 16, color: C.accent, fontSize: 10, lineHeight: 1.6 }}>
                      {simulationResult.recommendations.slice(0, 3).map((rec, idx) => (
                        <li key={idx} style={{ marginBottom: 4 }}>{rec}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, marginBottom: 4 }}>
                    <span style={{ color: C.muted }}>Business Impact</span>
                    <span style={{ color: C.red, fontWeight: 700 }}>HIGH</span>
                  </div>
                  <div style={{ width: "100%", background: C.surface, borderRadius: 4, height: 6, overflow: "hidden" }}>
                    <div style={{ background: C.red, height: "100%", width: "85%" }} />
                  </div>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, borderBottom: `1px solid ${C.border2}`, paddingBottom: 6 }}>
                  <span style={{ color: C.muted }}>Financial Loss</span>
                  <span style={{ color: C.text, fontWeight: 700 }}>$2.4M</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, borderBottom: `1px solid ${C.border2}`, paddingBottom: 6 }}>
                  <span style={{ color: C.muted }}>Assets at Risk</span>
                  <span style={{ color: C.text, fontWeight: 700 }}>{twinStats?.total_nodes || 47}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, borderBottom: `1px solid ${C.border2}`, paddingBottom: 6 }}>
                  <span style={{ color: C.muted }}>Recovery Time</span>
                  <span style={{ color: C.text, fontWeight: 700 }}>72h</span>
                </div>
              </div>
            )}
          </div>
          <SimulationPanel />
        </div>
      </div>

      {/* MITRE Bottom */}
      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
        <div style={{ color: C.orange, fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 12, display: "flex", alignItems: "center", gap: 8 }}>
            <Zap className="w-4 h-4" /> MITRE ATT&CK TACTICS
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 12 }}>
          {mitrePhases.map((phase) => (
            <div key={phase.id} style={{ 
              background: phase.active ? C.accent+"11" : C.surface, 
              border: `1px solid ${phase.active ? C.accent+"55" : C.border2}`, 
              borderRadius: 6, 
              padding: "10px",
              boxShadow: phase.active ? `0 0 10px ${C.accent}22` : "none"
            }}>
              <div style={{ color: phase.active ? C.accent : C.text, fontSize: 11, fontWeight: 600, marginBottom: 4 }}>{phase.name}</div>
              <div style={{ color: C.dim, fontSize: 10 }}>{phase.techniques} TTPs</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

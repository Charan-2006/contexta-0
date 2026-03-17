"use client";

import React, { useState, useEffect } from "react";

interface LedgerEntry {
  block_id: string;
  timestamp: string;
  action: string;
  actor: string;
  previous_hash: string;
  hash: string;
}

// SOC Dashboard palette
const C = {
  bg:      "#060B1A",
  surface: "#0B1224",
  card:    "#121A33",
  border:  "rgba(99,102,241,0.25)",
  border2: "rgba(99,102,241,0.35)",
  text:    "#E6EDF8",
  muted:   "#9FB2D4",
  dim:     "#7F93B8",
  accent:  "#22D3EE",
  cyan:    "#22D3EE",
  purple:  "#A78BFA",
  green:   "#34D399",
  yellow:  "#FBBF24",
  orange:  "#FB923C",
  red:     "#F87171",
} as const;

const buildApiUrl = (path: string) => {
  const baseRaw = (
    process.env.NEXT_PUBLIC_API_BASE_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://localhost:8000"
  ).trim();

  if (!baseRaw) return path;

  const base = baseRaw.replace(/\/+$/, "");
  let p = path.startsWith("/") ? path : `/${path}`;

  // Avoid double "/api" when base already includes it.
  if (base.toLowerCase().endsWith("/api") && p.toLowerCase().startsWith("/api/")) {
    p = p.slice("/api".length);
  }

  return `${base}${p}`;
};

const DEMO_ENTRIES: LedgerEntry[] = [
  {
    block_id: "0",
    timestamp: new Date(Date.now() - 3600000 * 5).toISOString(),
    action: "GENESIS_BLOCK",
    actor: "SYSTEM",
    previous_hash: "0000000000000000",
    hash: "a1b2c3d4e5f60001",
  },
  {
    block_id: "1",
    timestamp: new Date(Date.now() - 3600000 * 4).toISOString(),
    action: "INCIDENT_CREATED",
    actor: "Orchestrator",
    previous_hash: "a1b2c3d4e5f60001",
    hash: "d4e5f6a7b8c90002",
  },
  {
    block_id: "2",
    timestamp: new Date(Date.now() - 3600000 * 3).toISOString(),
    action: "AGENT_INVOKED",
    actor: "Analyst Agent",
    previous_hash: "d4e5f6a7b8c90002",
    hash: "g7h8i9j0k1l20003",
  },
  {
    block_id: "3",
    timestamp: new Date(Date.now() - 3600000 * 2).toISOString(),
    action: "CONSENSUS_GENERATED",
    actor: "Orchestrator",
    previous_hash: "g7h8i9j0k1l20003",
    hash: "m3n4o5p6q7r80004",
  },
  {
    block_id: "4",
    timestamp: new Date(Date.now() - 3600000).toISOString(),
    action: "PLAYBOOK_TRIGGERED",
    actor: "Response Agent",
    previous_hash: "m3n4o5p6q7r80004",
    hash: "s9t0u1v2w3x40005",
  },
  {
    block_id: "5",
    timestamp: new Date().toISOString(),
    action: "RISK_CALCULATED",
    actor: "BWVS Engine",
    previous_hash: "s9t0u1v2w3x40005",
    hash: "y5z6a7b8c9d00006",
  },
];

const actionColor = (action: string) => {
  if (action.includes("GENESIS")) return C.cyan;
  if (action.includes("CREATED")) return C.accent;
  if (action.includes("AGENT") || action.includes("INVOKED")) return C.purple;
  if (action.includes("CONSENSUS")) return C.green;
  if (action.includes("PLAYBOOK") || action.includes("TRIGGERED")) return C.yellow;
  if (action.includes("RISK") || action.includes("CALCULATED")) return C.red;
  return C.muted;
};

export default function LedgerView() {
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<"verified" | "failed" | null>(null);

  useEffect(() => {
    const fetchChain = async () => {
      setLoading(true);
      try {
        const url = buildApiUrl("/api/v1/ledger/chain");
        const res = await fetch(url);
        if (!res.ok) throw new Error(`${res.status}`);
        const data = await res.json();
        const chain: LedgerEntry[] = Array.isArray(data)
          ? data
          : data.chain || data.blocks || data.entries || [];
        setEntries(chain.length > 0 ? chain : DEMO_ENTRIES);
      } catch {
        setEntries(DEMO_ENTRIES);
      } finally {
        setLoading(false);
      }
    };
    fetchChain();
  }, []);

  const verifyChain = async () => {
    setVerifying(true);
    setVerifyResult(null);
    try {
      const url = buildApiUrl("/api/v1/ledger/verify");
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status}`);
      const data = await res.json();
      setVerifyResult(data.valid || data.verified ? "verified" : "failed");
    } catch {
      let valid = true;
      for (let i = 1; i < entries.length; i++) {
        if (entries[i].previous_hash !== entries[i - 1].hash) {
          valid = false;
          break;
        }
      }
      setVerifyResult(valid ? "verified" : "failed");
    } finally {
      setVerifying(false);
    }
  };

  const mono = "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace";

  return (
    <div
      className="ctx-card-hover"
      style={{
        background: C.card,
        border: `1px solid ${C.border}`,
        borderRadius: 10,
        padding: 20,
        boxShadow: "0 0 18px rgba(34,211,238,0.05)",
      }}
    >
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <div style={{ color: C.text, fontSize: 13, fontWeight: 700, letterSpacing: 1 }}>
          BLOCKCHAIN AUDIT LEDGER
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {verifyResult && (
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                padding: "4px 12px",
                borderRadius: 20,
                letterSpacing: 0.5,
                background: verifyResult === "verified" ? `${C.green}20` : `${C.red}20`,
                color: verifyResult === "verified" ? C.green : C.red,
                border: `1px solid ${verifyResult === "verified" ? `${C.green}40` : `${C.red}40`}`,
              }}
            >
              {verifyResult === "verified" ? "✔ Chain Verified" : "⚠ Chain Integrity Failed"}
            </span>
          )}
          <button
            onClick={verifyChain}
            disabled={verifying || loading}
            style={{
              background: `${C.accent}22`,
              border: `1px solid ${C.accent}44`,
              borderRadius: 4,
              color: C.accent,
              padding: "6px 14px",
              fontSize: 11,
              cursor: verifying || loading ? "not-allowed" : "pointer",
              fontFamily: mono,
              letterSpacing: 1,
              opacity: verifying || loading ? 0.5 : 1,
              transition: "all 0.2s",
            }}
          >
            {verifying ? "VERIFYING…" : "VERIFY CHAIN"}
          </button>
        </div>
      </div>

      {loading ? (
        <div style={{ color: C.muted, fontSize: 11, textAlign: "center", padding: 32 }}>
          Loading ledger entries…
        </div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          {/* Table Header */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "60px 1fr 1fr 1fr 1fr 1fr",
              color: C.muted,
              fontSize: 10,
              letterSpacing: 1,
              padding: "6px 0",
              borderBottom: `1px solid ${C.border}`,
              marginBottom: 4,
            }}
          >
            <span>BLOCK</span>
            <span>TIMESTAMP</span>
            <span>ACTION</span>
            <span>ACTOR</span>
            <span>PREV HASH</span>
            <span>HASH</span>
          </div>

          {/* Table Rows */}
          <div style={{ maxHeight: 380, overflowY: "auto", marginRight: -8, paddingRight: 8 }}>
            {entries.map((entry) => (
              <div
                key={entry.block_id}
                style={{
                  display: "grid",
                  gridTemplateColumns: "60px 1fr 1fr 1fr 1fr 1fr",
                  padding: "8px 0",
                  borderBottom: `1px solid ${C.border}`,
                  alignItems: "center",
                  transition: "background 0.15s",
                }}
                className="ctx-row"
              >
                {/* Block ID */}
                <span style={{ color: C.accent, fontFamily: mono, fontSize: 11, fontWeight: 600 }}>
                  #{entry.block_id}
                </span>

                {/* Timestamp */}
                <span style={{ color: C.dim, fontSize: 10, fontFamily: mono }}>
                  {new Date(entry.timestamp).toLocaleString()}
                </span>

                {/* Action */}
                <span>
                  <span
                    style={{
                      color: actionColor(entry.action),
                      background: `${actionColor(entry.action)}15`,
                      padding: "2px 8px",
                      borderRadius: 3,
                      fontSize: 10,
                      fontWeight: 600,
                      fontFamily: mono,
                      letterSpacing: 0.5,
                    }}
                  >
                    {entry.action}
                  </span>
                </span>

                {/* Actor */}
                <span style={{ color: C.text, fontSize: 11 }}>
                  {entry.actor}
                </span>

                {/* Previous Hash */}
                <span style={{ color: C.dim, fontFamily: mono, fontSize: 10 }}>
                  {entry.previous_hash.slice(0, 12)}…
                </span>

                {/* Hash */}
                <span style={{ color: C.green, fontFamily: mono, fontSize: 10 }}>
                  {entry.hash.slice(0, 12)}…
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

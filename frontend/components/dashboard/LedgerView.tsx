"use client";

import React, { useState, useEffect } from "react";
import { ledgerApi, type LedgerBlock } from "@/lib/api";
import { Loader2, RefreshCw, ShieldCheck, AlertOctagon } from "lucide-react";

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

const actionColor = (action: string) => {
  const a = (action || "").toUpperCase();
  if (a.includes("GENESIS")) return C.cyan;
  if (a.includes("CREATED") || a.includes("INCIDENT")) return C.accent;
  if (a.includes("AGENT") || a.includes("ANALYSIS")) return C.purple;
  if (a.includes("CONSENSUS")) return C.green;
  if (a.includes("PLAYBOOK") || a.includes("ACTION")) return C.yellow;
  if (a.includes("RISK") || a.includes("CALCULATED")) return C.red;
  return C.muted;
};

export default function LedgerView() {
  const [entries, setEntries] = useState<LedgerBlock[]>([]);
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<"verified" | "failed" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchChain = async () => {
    setLoading(true);
    setError(null);
    try {
      const blocks = await ledgerApi.getBlocks();
      const list = Array.isArray(blocks) ? blocks : (blocks as any)?.blocks || [];
      setEntries(list);
    } catch (err: unknown) {
      console.error("Ledger fetch error:", err);
      setError(err instanceof Error ? err.message : "Failed to load audit ledger");
      setEntries([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchChain();
    const interval = setInterval(fetchChain, 20000);
    return () => clearInterval(interval);
  }, []);

  const verifyChain = async () => {
    setVerifying(true);
    setVerifyResult(null);
    try {
      const res = await ledgerApi.verify();
      setVerifyResult(res.valid ? "verified" : "failed");
    } catch (err: unknown) {
      console.error("Verification failed:", err);
      setVerifyResult("failed");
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
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ color: C.text, fontSize: 13, fontWeight: 700, letterSpacing: 1 }}>
            IMMUTABLE AUDIT LEDGER
          </div>
          {loading && <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />}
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
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
              }}
            >
              {verifyResult === "verified" ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Chain Verified</span>
                </>
              ) : (
                <>
                  <AlertOctagon className="w-3.5 h-3.5" />
                  <span>Integrity Failed</span>
                </>
              )}
            </span>
          )}
          <button
            onClick={fetchChain}
            disabled={loading}
            style={{
              background: C.surface,
              color: C.muted,
              border: `1px solid ${C.border}`,
              borderRadius: 6,
              padding: "6px 10px",
              cursor: "pointer",
              fontSize: 11,
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
            }}
          >
            <RefreshCw className="w-3 h-3" />
            <span>Sync</span>
          </button>
          <button
            onClick={verifyChain}
            disabled={verifying}
            style={{
              background: `linear-gradient(135deg, ${C.cyan}22, ${C.purple}22)`,
              color: C.cyan,
              border: `1px solid ${C.cyan}60`,
              borderRadius: 6,
              padding: "6px 14px",
              cursor: verifying ? "not-allowed" : "pointer",
              fontSize: 11,
              fontWeight: 600,
              letterSpacing: 0.5,
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            {verifying ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5" />
            )}
            <span>{verifying ? "Verifying..." : "Verify Ledger"}</span>
          </button>
        </div>
      </div>

      {error && (
        <div style={{ color: C.red, fontSize: 11, padding: "8px 12px", background: `${C.red}15`, borderRadius: 6, marginBottom: 12 }}>
          {error}
        </div>
      )}

      {/* Ledger Table */}
      {entries.length === 0 && !loading ? (
        <div style={{ color: C.muted, textAlign: "center", padding: "24px 0", fontSize: 12 }}>
          No blocks recorded yet in cryptographic ledger.
        </div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${C.border}`, color: C.dim, textAlign: "left" }}>
                <th style={{ padding: "8px 12px", width: 70 }}>BLOCK #</th>
                <th style={{ padding: "8px 12px" }}>EVENT TYPE</th>
                <th style={{ padding: "8px 12px" }}>ACTOR</th>
                <th style={{ padding: "8px 12px" }}>PREV HASH</th>
                <th style={{ padding: "8px 12px" }}>BLOCK HASH</th>
                <th style={{ padding: "8px 12px", textAlign: "right" }}>TIMESTAMP</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((b, idx) => {
                const blockIdx = b.index ?? (b as any).block_number ?? idx;
                const evtType = b.event_type || (b as any).action_type || "EVENT";
                const actorName = b.actor || "SYSTEM";
                const prevHash = b.previous_hash || (b as any).prev || "00000000";
                const blockHash = b.hash || (b as any).block_hash || "";
                let tsStr = "";
                try {
                  if (typeof b.timestamp === "number") {
                    tsStr = new Date(b.timestamp * 1000).toLocaleTimeString();
                  } else if (b.timestamp) {
                    tsStr = new Date(b.timestamp).toLocaleTimeString();
                  }
                } catch {
                  tsStr = String(b.timestamp || "");
                }

                return (
                  <tr
                    key={blockIdx}
                    style={{
                      borderBottom: `1px solid ${C.border}22`,
                      transition: "background 0.15s ease",
                    }}
                  >
                    <td style={{ padding: "10px 12px", fontFamily: mono, color: C.cyan, fontWeight: 700 }}>
                      #{blockIdx}
                    </td>
                    <td style={{ padding: "10px 12px" }}>
                      <span
                        style={{
                          background: `${actionColor(evtType)}15`,
                          color: actionColor(evtType),
                          border: `1px solid ${actionColor(evtType)}35`,
                          padding: "2px 8px",
                          borderRadius: 4,
                          fontWeight: 600,
                          fontSize: 10,
                          fontFamily: mono,
                        }}
                      >
                        {evtType}
                      </span>
                    </td>
                    <td style={{ padding: "10px 12px", color: C.text, fontWeight: 500 }}>
                      {actorName}
                    </td>
                    <td style={{ padding: "10px 12px", fontFamily: mono, color: C.dim, fontSize: 10 }}>
                      {prevHash.substring(0, 16)}...
                    </td>
                    <td style={{ padding: "10px 12px", fontFamily: mono, color: C.cyan, fontSize: 10 }}>
                      {blockHash ? `${blockHash.substring(0, 16)}...` : "—"}
                    </td>
                    <td style={{ padding: "10px 12px", textAlign: "right", color: C.muted, fontFamily: mono }}>
                      {tsStr}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

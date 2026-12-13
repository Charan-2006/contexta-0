"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import LedgerView from "@/components/dashboard/LedgerView";
import { ledgerApi, type LedgerVerification } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { Card, EmptyState, ErrorNote, Label, SkeletonRows, StatBox } from "./SocPrimitives";
import { BlockchainViz, BlockVerdict } from "./SocVisuals";
import { C, type AuditBlockSummary } from "./types";

const MONO = "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace";

export default function SocBlockchainTab({
  blocks,
  blockTotal,
  loaded,
}: {
  blocks: AuditBlockSummary[]; // newest first
  blockTotal: number | null;
  loaded: boolean;
}) {
  const [verification, setVerification] = useState<LedgerVerification | null>(null);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const verify = useCallback(async () => {
    setVerifying(true);
    try {
      setVerification(await ledgerApi.verify());
      setCheckedAt(new Date());
      setError(null);
    } catch (err) {
      setVerification(null); // a failed check must not leave an old "verified" on screen
      setError(errorText(err, "Ledger verification failed to run"));
    } finally {
      setVerifying(false);
    }
  }, []);

  // Re-verify on open and whenever the chain grows.
  useEffect(() => {
    verify();
  }, [verify, blockTotal]);

  const invalid = useMemo(() => (verification ? new Set(verification.invalid_blocks) : null), [verification]);
  const latest = blocks[0];

  return (
    <div>
      <div style={{ display: "flex", gap: 12, marginBottom: 20, flexWrap: "wrap" }} data-testid="ledger-integrity">
        <StatBox
          label="CHAIN INTEGRITY"
          value={verification ? (verification.valid ? "Chain Verified" : "CHAIN BROKEN") : error ? "UNKNOWN" : "Verifying…"}
          sub={
            verification
              ? verification.valid
                ? `${verification.blocks_verified} blocks verified to genesis`
                : `${verification.invalid_blocks.length} of ${verification.blocks_verified} blocks failed: ${verification.invalid_blocks.slice(0, 8).join(", ")}`
              : error
                ? "Verification could not run"
                : "Recomputing every block hash"
          }
          color={verification ? (verification.valid ? C.green : C.red) : error ? C.red : C.muted}
        />
        <StatBox label="TOTAL BLOCKS" value={blockTotal ?? "—"} sub="Stored in ledger_blocks" color={C.accent} />
        <StatBox
          label="LATEST BLOCK"
          value={latest ? latest.hash.slice(0, 8) : "—"}
          sub={latest ? `Block ${latest.index} · ${latest.op}` : "No blocks yet"}
          color={C.cyan}
        />
        <Card style={{ flex: 1, minWidth: 120 }}>
          <Label>LAST CHECK</Label>
          <div style={{ color: C.text, fontSize: 13, marginBottom: 8 }}>
            {checkedAt ? checkedAt.toLocaleTimeString() : "—"}
            {typeof verification?.verification_time === "number" && (
              <span style={{ color: C.dim, fontSize: 11 }}> · {(verification.verification_time * 1000).toFixed(1)} ms</span>
            )}
          </div>
          <button
            type="button"
            onClick={verify}
            disabled={verifying}
            style={{
              background: `${C.accent}18`, border: `1px solid ${C.accent}55`, color: C.accent, borderRadius: 4,
              padding: "5px 10px", fontSize: 10, fontWeight: 700, cursor: verifying ? "wait" : "pointer", fontFamily: MONO,
            }}
          >
            {verifying ? "VERIFYING…" : "VERIFY AGAIN"}
          </button>
        </Card>
      </div>

      {error && (
        <div style={{ marginBottom: 16 }}>
          <ErrorNote message={error} onRetry={verify} />
        </div>
      )}
      {verification?.issues && verification.issues.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <ErrorNote message={verification.issues.slice(0, 5).join(" · ")} />
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <Card glow={C.accent}>
          <Label color={C.accent}>NEWEST BLOCKS</Label>
          {!loaded ? (
            <SkeletonRows rows={6} height={48} />
          ) : blocks.length === 0 ? (
            <EmptyState title="No audit blocks yet" hint="Blocks appear when incidents, analyses or playbooks run." />
          ) : (
            <BlockchainViz blocks={blocks} invalid={invalid} />
          )}
        </Card>
        <Card>
          <Label color={C.green}>AUDIT LOG{blockTotal !== null && blocks.length < blockTotal ? ` — LATEST ${blocks.length} OF ${blockTotal}` : ""}</Label>
          <div style={{ maxHeight: 480, overflowY: "auto" }}>
            {!loaded && <SkeletonRows rows={6} height={48} />}
            {loaded && blocks.length === 0 && <EmptyState title="No audit blocks yet" />}
            {blocks.map((b) => (
              <div
                key={b.index}
                style={{ marginBottom: 8, padding: "8px 10px", background: C.surface, borderRadius: 4, fontFamily: MONO, fontSize: 11 }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 3 }}>
                  <span style={{ color: C.accent }}>Block {b.index} · {b.hash.slice(0, 16)}</span>
                  <BlockVerdict index={b.index} invalid={invalid} />
                </div>
                <div style={{ display: "flex", gap: 16, marginBottom: 2 }}>
                  <span>
                    <span style={{ color: C.muted }}>OP: </span>
                    <span style={{ color: C.yellow }}>{b.op}</span>
                  </span>
                  <span>
                    <span style={{ color: C.muted }}>BY: </span>
                    <span style={{ color: C.text }}>{b.actor}</span>
                  </span>
                </div>
                <div style={{ color: C.dim, fontSize: 10 }}>prev: {b.prev.slice(0, 16)}</div>
                <div style={{ color: C.dim, fontSize: 10 }}>{b.ts ? new Date(b.ts).toLocaleString() : ""}</div>
              </div>
            ))}
          </div>
        </Card>
      </div>
      <div style={{ marginTop: 16 }}>
        <LedgerView />
      </div>
    </div>
  );
}

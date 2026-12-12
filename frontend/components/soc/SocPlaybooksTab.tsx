"use client";

import { useCallback, useEffect, useState } from "react";
import { playbooksApi, type Playbook, type PlaybookExecution } from "@/lib/api";
import PlaybookApprovalQueue from "@/components/common/PlaybookApprovalQueue";
import { Badge, Card } from "./SocPrimitives";
import { C } from "./types";

/** Must match backend app/playbooks/connectors.py DESTRUCTIVE_ACTIONS. */
const DESTRUCTIVE_ACTIONS = new Set(["isolate_host", "block_ip", "disable_user", "revoke_sessions", "quarantine_file"]);
const CARD_COLORS = [C.red, C.orange, C.purple, C.cyan, C.blue, C.teal];

interface StepView {
  name: string;
  action: string;
}

function stepsOf(playbook: Playbook): StepView[] {
  return (Array.isArray(playbook.steps) ? playbook.steps : []).map((s, i) => {
    const step = s as Record<string, unknown>;
    return {
      name: String(step.name ?? `Step ${i + 1}`),
      action: String(step.action ?? step.action_type ?? "manual"),
    };
  });
}

function outcomeText(ex: PlaybookExecution): { text: string; color: string } {
  if (ex.status === "pending_approval") {
    const p = ex.dry_run_preview;
    return { text: `Paused for approval: ${p?.action} → ${p?.target} (see queue above)`, color: C.warning };
  }
  if (ex.status === "completed") {
    const dryRun = (ex.step_results || []).filter((s) => s.status === "dry_run").length;
    return { text: `Completed${dryRun ? ` — ${dryRun} step(s) dry-run (no connector configured)` : ""}`, color: C.green };
  }
  if (ex.status === "failed") return { text: `Failed: ${ex.error_message || "a step failed"}`, color: C.red };
  return { text: `Status: ${ex.status}`, color: C.muted };
}

export default function SocPlaybooksTab() {
  const [playbooks, setPlaybooks] = useState<Playbook[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, PlaybookExecution | string>>({});
  const [queueKey, setQueueKey] = useState(0);

  const load = useCallback(async () => {
    try {
      setPlaybooks((await playbooksApi.list({ page_size: 50 })) || []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load playbooks");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (pb: Playbook) => {
    setRunningId(pb.id);
    try {
      const execution = await playbooksApi.execute(pb.id, { parameters: { source: "SocPlaybooksTab" } });
      setResults((r) => ({ ...r, [pb.id]: execution }));
      setQueueKey((k) => k + 1);
    } catch (err) {
      setResults((r) => ({ ...r, [pb.id]: err instanceof Error ? err.message : "Execution failed" }));
    } finally {
      setRunningId(null);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <PlaybookApprovalQueue refreshKey={queueKey} />

      {loading && <div style={{ color: C.muted, fontSize: 11 }}>Loading playbooks…</div>}
      {error && <div style={{ color: C.red, fontSize: 11 }}>{error}</div>}
      {!loading && !error && playbooks.length === 0 && (
        <div style={{ color: C.dim, fontSize: 11 }}>No playbooks configured.</div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(2,1fr)", gap: 16 }}>
        {playbooks.map((pb, idx) => {
          const color = CARD_COLORS[idx % CARD_COLORS.length];
          const steps = stepsOf(pb);
          const needsApproval = steps.some((s) => DESTRUCTIVE_ACTIONS.has(s.action));
          const result = results[pb.id];
          const outcome = typeof result === "string" ? { text: result, color: C.red } : result ? outcomeText(result) : null;
          return (
            <Card key={pb.id} glow={color} className="ctx-card-hover">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <div>
                  <div style={{ color, fontWeight: 700, fontSize: 14, letterSpacing: 1 }}>{pb.name}</div>
                  <div style={{ color: C.muted, fontSize: 10, marginTop: 2 }}>
                    {pb.category} · {steps.length} step(s){pb.description ? ` · ${pb.description}` : ""}
                  </div>
                </div>
                <Badge label={pb.is_active ? "ACTIVE" : "DISABLED"} color={pb.is_active ? C.green : C.dim} />
              </div>
              {steps.map((s, i) => {
                const destructive = DESTRUCTIVE_ACTIONS.has(s.action);
                return (
                  <div key={i} style={{ display: "flex", gap: 10, marginBottom: 8, alignItems: "flex-start" }}>
                    <div
                      style={{
                        width: 22, height: 22, borderRadius: "50%", background: `${color}22`,
                        border: `1px solid ${color}55`, display: "flex", alignItems: "center",
                        justifyContent: "center", fontSize: 10, color, flexShrink: 0,
                      }}
                    >
                      {i + 1}
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <span style={{ color: C.text, fontSize: 12 }}>{s.name}</span>
                        <Badge label={destructive ? "APPROVAL" : "AUTO"} color={destructive ? C.warning : C.green} />
                      </div>
                      <div style={{ color: C.muted, fontSize: 11, fontFamily: "'JetBrains Mono', monospace" }}>{s.action}</div>
                    </div>
                  </div>
                );
              })}
              {needsApproval && (
                <div style={{ color: C.dim, fontSize: 10, marginTop: 4 }}>
                  Destructive steps pause for human approval before anything is dispatched.
                </div>
              )}
              <button
                type="button"
                disabled={runningId === pb.id || !pb.is_active}
                onClick={() => run(pb)}
                style={{
                  marginTop: 12, width: "100%", padding: "8px 12px", background: `${color}18`,
                  border: `1px solid ${color}55`, color, borderRadius: 6, fontSize: 11, fontWeight: 700,
                  letterSpacing: 1, cursor: "pointer", fontFamily: "'JetBrains Mono', monospace",
                }}
              >
                {runningId === pb.id ? "RUNNING…" : "▶ EXECUTE PLAYBOOK"}
              </button>
              {outcome && <div style={{ color: outcome.color, fontSize: 11, marginTop: 8 }}>{outcome.text}</div>}
            </Card>
          );
        })}
      </div>
    </div>
  );
}

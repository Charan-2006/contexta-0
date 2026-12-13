"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/api/client";
import { playbooksApi, type PlaybookExecution } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { useToast } from "./Toast";

/**
 * Human-in-the-loop approval queue: executions paused before a destructive
 * step (GET /api/playbooks/executions?status=pending_approval). Shows the exact
 * dry-run preview (action, target, connector, rollback) and lets an analyst /
 * admin approve or reject it. The backend enforces who may approve (admin for
 * Tier-0 / critical, never the requester) and reports why in the error.
 */

const C = {
  surface: "#0B1224",
  card: "#121A33",
  border: "rgba(99,102,241,0.25)",
  text: "#E6EDF8",
  muted: "#9FB2D4",
  dim: "#7F93B8",
  accent: "#22D3EE",
  purple: "#A78BFA",
  green: "#22C55E",
  warning: "#F59E0B",
  red: "#EF4444",
};
const MONO = "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace";

interface Props {
  /** Bump to force a reload (e.g. right after dispatching a playbook). */
  refreshKey?: number;
  /** Called after an approve/reject changes an execution. */
  onChange?: (execution: PlaybookExecution) => void;
  pollMs?: number;
}

interface Feedback {
  kind: "ok" | "error";
  text: string;
}

function describeOutcome(execution: PlaybookExecution): string {
  const steps = execution.step_results || [];
  const dispatched = steps.filter((s) => s.status === "completed").length;
  const dryRun = steps.filter((s) => s.status === "dry_run").length;
  switch (execution.status) {
    case "completed":
      return `Completed: ${dispatched} step(s) dispatched, ${dryRun} dry-run (no connector configured).`;
    case "pending_approval":
      return `Approved. Paused again before the next destructive step (${execution.dry_run_preview?.action}).`;
    case "failed":
      return `Failed: ${execution.error_message || "a step failed"}`;
    case "cancelled":
      return `Rejected: ${execution.rejection_reason || "cancelled"}`;
    default:
      return `Status: ${execution.status}`;
  }
}

export default function PlaybookApprovalQueue({ refreshKey = 0, onChange, pollMs = 15000 }: Props) {
  const toast = useToast();
  const [items, setItems] = useState<PlaybookExecution[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<Record<string, Feedback>>({});

  const load = useCallback(async () => {
    try {
      const res = await playbooksApi.listExecutions("pending_approval");
      setItems(res.items || []);
      setLoadError(null);
    } catch (err) {
      setLoadError(errorText(err, "Approval queue could not be loaded"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, pollMs);
    return () => clearInterval(timer);
  }, [load, pollMs, refreshKey]);

  const decide = async (execution: PlaybookExecution, decision: "approve" | "reject") => {
    const reason = (reasons[execution.id] || "").trim();
    if (decision === "reject" && !reason) {
      setFeedback((f) => ({ ...f, [execution.id]: { kind: "error", text: "Enter a rejection reason first." } }));
      return;
    }
    setBusyId(execution.id);
    try {
      const updated =
        decision === "approve"
          ? await playbooksApi.approveExecution(execution.id)
          : await playbooksApi.rejectExecution(execution.id, reason);
      setFeedback((f) => ({ ...f, [execution.id]: { kind: "ok", text: describeOutcome(updated) } }));
      const text = describeOutcome(updated);
      if (updated.status === "failed") toast.error(new Error(text));
      else toast.success(text, decision === "approve" ? "Approved" : "Rejected");
      onChange?.(updated);
      await load();
    } catch (err) {
      // 403 carries the backend's reason: wrong role, or the four-eyes rule.
      setFeedback((f) => ({ ...f, [execution.id]: { kind: "error", text: errorText(err, "Decision was not recorded") } }));
      toast.error(err, "Decision was not recorded");
      if (err instanceof ApiError && err.status === 409) await load();
    } finally {
      setBusyId(null);
    }
  };

  const decided = Object.entries(feedback).filter(([id]) => !items.some((i) => i.id === id));

  return (
    <div style={{ background: C.card, border: `1px solid ${C.warning}55`, borderRadius: 8, padding: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <div style={{ color: C.warning, fontSize: 11, letterSpacing: 2, fontWeight: 700 }}>
          PENDING APPROVALS — DESTRUCTIVE CONTAINMENT
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span style={{ color: C.muted, fontSize: 10, fontFamily: MONO }}>{items.length} pending</span>
          <button
            type="button"
            onClick={load}
            style={{ background: "transparent", border: `1px solid ${C.border}`, color: C.muted, borderRadius: 4,
                     padding: "2px 8px", fontSize: 10, cursor: "pointer", fontFamily: MONO }}
          >
            REFRESH
          </button>
        </div>
      </div>

      {loading && <div style={{ color: C.muted, fontSize: 11 }}>Loading approval queue…</div>}
      {loadError && <div style={{ color: C.red, fontSize: 11 }}>{loadError}</div>}
      {!loading && !loadError && items.length === 0 && (
        <div style={{ color: C.dim, fontSize: 11 }}>No executions are waiting for approval.</div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {items.map((ex) => {
          const p = ex.dry_run_preview;
          const fb = feedback[ex.id];
          const adminOnly = p?.approval_policy?.required_role === "admin";
          return (
            <div key={ex.id} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 6, padding: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span style={{ color: C.text, fontSize: 12, fontWeight: 600 }}>
                  {ex.playbook_name || "Playbook"} · step {(p?.step_index ?? ex.pending_step_index ?? 0) + 1}
                  {p?.step_name ? ` (${p.step_name})` : ""}
                </span>
                <span style={{ color: adminOnly ? C.red : C.warning, fontSize: 10, fontFamily: MONO, fontWeight: 700 }}>
                  {adminOnly ? "ADMIN APPROVAL REQUIRED" : "ANALYST OR ADMIN"}
                </span>
              </div>

              {p ? (
                <div style={{ display: "grid", gridTemplateColumns: "110px 1fr", gap: "3px 10px", marginTop: 8, fontSize: 11 }}>
                  <span style={{ color: C.muted }}>Action</span>
                  <span style={{ color: C.red, fontFamily: MONO, fontWeight: 700 }}>{p.action}</span>
                  <span style={{ color: C.muted }}>Target</span>
                  <span style={{ color: C.text, fontFamily: MONO }}>
                    {p.target}
                    {p.target_asset?.name ? ` — ${p.target_asset.name}` : ""}
                    {p.target_asset?.tier0 ? " (Tier-0)" : ""}
                  </span>
                  <span style={{ color: C.muted }}>Connector</span>
                  <span style={{ color: p.will_dispatch ? C.green : C.warning, fontFamily: MONO }}>
                    {p.will_dispatch ? `LIVE → ${p.endpoint}` : "DRY RUN — connector URL not configured, nothing will be sent"}
                  </span>
                  <span style={{ color: C.muted }}>Rollback</span>
                  <span style={{ color: C.text }}>{p.rollback_plan}</span>
                  <span style={{ color: C.muted }}>Why approval</span>
                  <span style={{ color: C.text }}>{p.approval_policy?.reason}</span>
                  {ex.incident_id && (
                    <>
                      <span style={{ color: C.muted }}>Incident</span>
                      <span style={{ color: C.dim, fontFamily: MONO }}>{ex.incident_id}</span>
                    </>
                  )}
                </div>
              ) : (
                <div style={{ color: C.dim, fontSize: 11, marginTop: 6 }}>No preview recorded.</div>
              )}

              <div style={{ display: "flex", gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
                <button
                  type="button"
                  disabled={busyId === ex.id}
                  onClick={() => decide(ex, "approve")}
                  style={{ background: `${C.green}22`, border: `1px solid ${C.green}66`, color: C.green, borderRadius: 4,
                           padding: "5px 12px", fontSize: 11, fontWeight: 700, cursor: "pointer", fontFamily: MONO }}
                >
                  {busyId === ex.id ? "WORKING…" : "APPROVE"}
                </button>
                <input
                  value={reasons[ex.id] || ""}
                  onChange={(e) => setReasons((r) => ({ ...r, [ex.id]: e.target.value }))}
                  placeholder="Rejection reason (required to reject)"
                  maxLength={2000}
                  style={{ flex: 1, minWidth: 180, background: C.card, border: `1px solid ${C.border}`, color: C.text,
                           borderRadius: 4, padding: "5px 8px", fontSize: 11 }}
                />
                <button
                  type="button"
                  disabled={busyId === ex.id}
                  onClick={() => decide(ex, "reject")}
                  style={{ background: `${C.red}1A`, border: `1px solid ${C.red}66`, color: C.red, borderRadius: 4,
                           padding: "5px 12px", fontSize: 11, fontWeight: 700, cursor: "pointer", fontFamily: MONO }}
                >
                  REJECT
                </button>
              </div>
              {fb && (
                <div style={{ color: fb.kind === "ok" ? C.green : C.red, fontSize: 11, marginTop: 6 }}>{fb.text}</div>
              )}
            </div>
          );
        })}
      </div>

      {decided.length > 0 && (
        <div style={{ marginTop: 10, borderTop: `1px solid ${C.border}`, paddingTop: 8 }}>
          {decided.map(([id, fb]) => (
            <div key={id} style={{ color: fb.kind === "ok" ? C.green : C.red, fontSize: 11, fontFamily: MONO }}>
              {id.slice(0, 8)}: {fb.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

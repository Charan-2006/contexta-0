"use client";

import { useId, useMemo, useState, type FormEvent } from "react";
import { playbooksApi, type Asset, type Incident, type Playbook, type PlaybookExecution } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { useToast } from "./Toast";

const C = {
  surface: "#0B1224",
  border: "rgba(99,102,241,0.35)",
  text: "#E6EDF8",
  muted: "#9FB2D4",
  dim: "#7F93B8",
  accent: "#22D3EE",
  green: "#22C55E",
  warning: "#F59E0B",
  red: "#EF4444",
};
const MONO = "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace";
const FIELD = {
  width: "100%", background: C.surface, border: `1px solid ${C.border}`, color: C.text,
  borderRadius: 4, padding: "6px 8px", fontSize: 11, fontFamily: MONO,
};

/** Must match DESTRUCTIVE_ACTIONS in backend app/playbooks/connectors.py. */
const TARGET_FIELDS: Record<string, { label: string; placeholder: string; iocKey?: string }> = {
  isolate_host: { label: "Host to isolate", placeholder: "Hostname or IP, e.g. web-01.internal.corp" },
  block_ip: { label: "IP address to block", placeholder: "e.g. 203.0.113.45", iocKey: "ips" },
  disable_user: { label: "Account to disable", placeholder: "Username or email", iocKey: "usernames" },
  revoke_sessions: { label: "Account to sign out", placeholder: "Username or email", iocKey: "usernames" },
  quarantine_file: { label: "File to quarantine", placeholder: "SHA-256 hash or path", iocKey: "hashes" },
};

export const isDestructiveAction = (action: string): boolean => action in TARGET_FIELDS;

export interface PlaybookStepView {
  name: string;
  action: string;
}

export function playbookSteps(playbook: Playbook): PlaybookStepView[] {
  return (Array.isArray(playbook.steps) ? playbook.steps : []).map((s, i) => {
    const step = s as Record<string, unknown>;
    return {
      name: String(step.name ?? `Step ${i + 1}`),
      action: String(step.action ?? step.action_type ?? "manual"),
    };
  });
}

/** What actually happened, from the execution the backend returned. */
export function describeExecution(ex: PlaybookExecution): { text: string; color: string } {
  if (ex.status === "pending_approval") {
    const p = ex.dry_run_preview;
    return { text: `PENDING APPROVAL: ${p?.action} → ${p?.target}. Nothing is sent until it is approved.`, color: C.warning };
  }
  if (ex.status === "completed") {
    const dryRun = (ex.step_results || []).filter((s) => s.status === "dry_run").length;
    return { text: `Completed${dryRun ? `: ${dryRun} step(s) were dry runs (no connector configured)` : ""}`, color: C.green };
  }
  if (ex.status === "failed") {
    const reason = ex.error_message || (ex.step_results || []).find((s) => s.error)?.error || "a step failed";
    return { text: `Failed: ${reason}`, color: C.red };
  }
  return { text: `Status: ${ex.status}`, color: C.muted };
}

interface Props {
  playbook: Playbook;
  incidents: Incident[];
  assets: Asset[];
  initialTarget?: string;
  initialIncidentId?: string;
  /** Recorded in the execution parameters so the audit trail shows where it was started. */
  source: string;
  onDispatched?: (execution: PlaybookExecution) => void;
}

export default function PlaybookDispatchForm({
  playbook,
  incidents,
  assets,
  initialTarget = "",
  initialIncidentId = "",
  source,
  onDispatched,
}: Props) {
  const toast = useToast();
  const id = useId();
  const [target, setTarget] = useState(initialTarget);
  const [incidentId, setIncidentId] = useState(initialIncidentId);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ text: string; color: string } | null>(null);

  const containment = playbookSteps(playbook).find((s) => isDestructiveAction(s.action))?.action;
  const field = containment
    ? TARGET_FIELDS[containment]
    : { label: "Target (optional)", placeholder: "Hostname or IP" };

  const suggestions = useMemo(() => {
    const iocKey = containment ? TARGET_FIELDS[containment].iocKey : undefined;
    if (iocKey) {
      const linked = incidentId ? incidents.filter((i) => i.id === incidentId) : incidents;
      const values = linked.flatMap((i) => (Array.isArray(i.iocs?.[iocKey]) ? (i.iocs[iocKey] as unknown[]).map(String) : []));
      return Array.from(new Set(values)).map((value) => ({ value, label: "Indicator from incident" }));
    }
    return assets
      .map((a) => ({ value: a.hostname || a.ip_address || a.name, label: a.name }))
      .filter((s) => Boolean(s.value));
  }, [assets, containment, incidentId, incidents]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = target.trim();
    if (containment && !value && !incidentId) {
      setOutcome({ text: "Enter a target, or link an incident that has one.", color: C.warning });
      return;
    }
    setBusy(true);
    setOutcome(null);
    try {
      const execution = await playbooksApi.execute(playbook.id, {
        incident_id: incidentId || undefined,
        parameters: { source, ...(value ? { target: value } : {}) },
      });
      const result = describeExecution(execution);
      setOutcome(result);
      if (execution.status === "pending_approval") toast.warning(result.text, `${playbook.name} needs approval`);
      else if (execution.status === "failed") toast.error(new Error(`${playbook.name}: ${result.text}`));
      else toast.success(result.text, playbook.name);
      onDispatched?.(execution);
    } catch (err) {
      setOutcome({ text: errorText(err, "Playbook could not be dispatched"), color: C.red });
      toast.error(err, "Playbook could not be dispatched");
    } finally {
      setBusy(false);
    }
  };

  const disabled = busy || !playbook.is_active;
  return (
    <form onSubmit={submit} data-testid="playbook-dispatch" style={{ marginTop: 12 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <div>
          <label htmlFor={`${id}-target`} style={{ color: C.muted, fontSize: 10, display: "block", marginBottom: 3 }}>
            {field.label}
          </label>
          <input
            id={`${id}-target`}
            list={`${id}-suggestions`}
            value={target}
            maxLength={255}
            autoComplete="off"
            placeholder={field.placeholder}
            onChange={(e) => setTarget(e.target.value)}
            style={FIELD}
          />
          <datalist id={`${id}-suggestions`}>
            {suggestions.map((s) => (
              <option key={`${s.value}-${s.label}`} value={s.value}>{s.label}</option>
            ))}
          </datalist>
        </div>
        <div>
          <label htmlFor={`${id}-incident`} style={{ color: C.muted, fontSize: 10, display: "block", marginBottom: 3 }}>
            Linked incident (optional)
          </label>
          <select id={`${id}-incident`} value={incidentId} onChange={(e) => setIncidentId(e.target.value)} style={FIELD}>
            <option value="">None</option>
            {incidents.map((i) => (
              <option key={i.id} value={i.id}>
                {String(i.severity).toUpperCase()} · {i.title}
              </option>
            ))}
          </select>
        </div>
      </div>
      <button
        type="submit"
        disabled={disabled}
        style={{
          marginTop: 10, width: "100%", padding: "8px 12px", borderRadius: 6, fontSize: 11, fontWeight: 700,
          letterSpacing: 1, fontFamily: MONO, cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.6 : 1,
          background: `${containment ? C.warning : C.accent}18`,
          border: `1px solid ${containment ? C.warning : C.accent}55`,
          color: containment ? C.warning : C.accent,
        }}
      >
        {busy ? "DISPATCHING…" : !playbook.is_active ? "PLAYBOOK DISABLED" : containment ? "REQUEST CONTAINMENT" : "EXECUTE PLAYBOOK"}
      </button>
      {containment && (
        <div style={{ color: C.dim, fontSize: 10, marginTop: 6 }}>
          Destructive steps wait for approval by a different operator before anything is sent.
        </div>
      )}
      {outcome && (
        <div role="status" data-testid="dispatch-outcome" style={{ color: outcome.color, fontSize: 11, marginTop: 8, overflowWrap: "anywhere" }}>
          {outcome.text}
        </div>
      )}
    </form>
  );
}

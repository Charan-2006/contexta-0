"use client";

import { useEffect, useState } from "react";
import { X, Play } from "lucide-react";
import PlaybookDispatchForm, { isDestructiveAction, playbookSteps } from "@/components/common/PlaybookDispatchForm";
import { EmptyState, ErrorNote, SkeletonRows } from "@/components/soc/SocPrimitives";
import { assetsApi, incidentsApi, playbooksApi, type Asset, type Incident, type Playbook, type Risk } from "@/lib/api";
import { errorText } from "@/lib/errors";

interface PlaybookModalProps {
  /** The risk being responded to; null keeps the modal closed. */
  risk: Risk | null;
  onClose: () => void;
}

const C = {
  surface: "#0B1224",
  card: "#121A33",
  border: "rgba(99,102,241,0.25)",
  border2: "rgba(99,102,241,0.35)",
  text: "#E6EDF8",
  muted: "#9FB2D4",
  accent: "#22D3EE",
  warning: "#F59E0B",
};

/** Choose a stored playbook for a risk and dispatch it, with the risk's own asset as the default target. */
export default function PlaybookModal({ risk, onClose }: PlaybookModalProps) {
  const [playbooks, setPlaybooks] = useState<Playbook[] | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!risk) return;
    let active = true;
    setPlaybooks(null);
    setError(null);
    Promise.allSettled([
      playbooksApi.list({ page_size: 50 }),
      incidentsApi.list({ page_size: 100 }),
      assetsApi.list({ page_size: 100 }),
    ]).then(([pb, inc, asset]) => {
      if (!active) return;
      if (inc.status === "fulfilled") setIncidents(inc.value);
      if (asset.status === "fulfilled") setAssets(asset.value);
      if (pb.status === "fulfilled") {
        const list = pb.value.filter((p) => p.is_active);
        setPlaybooks(list);
        // A risk is a vulnerability on an asset, so start from the vulnerability playbook when there is one.
        setSelectedId((list.find((p) => /vulnerab/i.test(`${p.category} ${p.name}`)) || list[0])?.id ?? null);
      } else {
        setPlaybooks([]);
        setError(errorText(pb.reason, "Playbooks could not be loaded"));
      }
    });
    return () => {
      active = false;
    };
  }, [risk]);

  useEffect(() => {
    if (!risk) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [risk, onClose]);

  if (!risk) return null;

  const selected = playbooks?.find((p) => p.id === selectedId) || null;
  const steps = selected ? playbookSteps(selected) : [];
  // Only a host-type step may be prefilled from the asset; blocking the asset's own IP would be wrong.
  const containment = steps.find((s) => isDestructiveAction(s.action))?.action;
  const host = String(risk.asset_data?.hostname || risk.asset_data?.ip_address || risk.asset_data?.name || "");
  const initialTarget = !containment || containment === "isolate_host" ? host : "";
  const linked = incidents.find((i) => i.risk_id === risk.id);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Dispatch a response playbook"
        onClick={(e) => e.stopPropagation()}
        style={{ background: C.surface, border: `1px solid ${C.border2}`, boxShadow: "0 0 50px rgba(34,211,238,0.15)" }}
        className="rounded-xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden"
      >
        <div style={{ borderBottom: `1px solid ${C.border}` }} className="flex items-center justify-between gap-4 p-4 px-6 shrink-0">
          <div className="min-w-0">
            <div className="text-sm font-bold text-white flex items-center gap-2">
              <Play className="w-4 h-4 text-cyan-400" /> Dispatch a response playbook
            </div>
            <p className="text-xs mt-1" style={{ color: C.muted }}>
              {risk.title} · BWVS {risk.bwvs_score.toFixed(1)}
            </p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="text-slate-400 hover:text-white p-1 rounded">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {error && <ErrorNote message={error} />}
          {playbooks === null && <SkeletonRows rows={5} height={30} />}
          {playbooks?.length === 0 && !error && <EmptyState title="No active playbooks" />}
          {selected && (
            <>
              <label htmlFor="risk-playbook" style={{ color: C.muted, fontSize: 10, display: "block", marginBottom: 3 }}>
                Playbook
              </label>
              <select
                id="risk-playbook"
                value={selected.id}
                onChange={(e) => setSelectedId(e.target.value)}
                style={{ width: "100%", background: C.card, border: `1px solid ${C.border2}`, color: C.text, borderRadius: 4, padding: "7px 8px", fontSize: 12 }}
              >
                {(playbooks || []).map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              {selected.description && <p className="text-xs mt-2" style={{ color: C.muted }}>{selected.description}</p>}
              <ol className="mt-3 space-y-1">
                {steps.map((s, i) => (
                  <li key={i} className="text-xs flex justify-between" style={{ color: C.text }}>
                    <span>{i + 1}. {s.name}</span>
                    <span style={{ color: isDestructiveAction(s.action) ? C.warning : C.muted }} className="font-mono">
                      {s.action}{isDestructiveAction(s.action) ? " · needs approval" : ""}
                    </span>
                  </li>
                ))}
              </ol>
              <PlaybookDispatchForm
                key={`${risk.id}-${selected.id}`}
                playbook={selected}
                incidents={incidents}
                assets={assets}
                initialTarget={initialTarget}
                initialIncidentId={linked?.id}
                source="RisksView"
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

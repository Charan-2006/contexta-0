"use client";

import { useCallback, useEffect, useState } from "react";
import PlaybookApprovalQueue from "@/components/common/PlaybookApprovalQueue";
import PlaybookDispatchForm, { isDestructiveAction, playbookSteps } from "@/components/common/PlaybookDispatchForm";
import { assetsApi, incidentsApi, playbooksApi, type Asset, type Incident, type Playbook } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { Badge, Card, EmptyState, ErrorNote, SkeletonRows } from "./SocPrimitives";
import { C } from "./types";

const CARD_COLORS = [C.red, C.orange, C.purple, C.cyan, C.blue, C.teal];
const CLOSED = new Set(["resolved", "closed"]);

export default function SocPlaybooksTab() {
  const [playbooks, setPlaybooks] = useState<Playbook[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [queueKey, setQueueKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    const [pbRes, incRes, assetRes] = await Promise.allSettled([
      playbooksApi.list({ page_size: 50 }),
      incidentsApi.list({ page_size: 50 }),
      assetsApi.list({ page_size: 100 }),
    ]);
    if (pbRes.status === "fulfilled") setPlaybooks(pbRes.value || []);
    // Incidents and assets only feed the target pickers; typing a target still works without them.
    if (incRes.status === "fulfilled") setIncidents((incRes.value || []).filter((i) => !CLOSED.has(i.status)));
    if (assetRes.status === "fulfilled") setAssets(assetRes.value || []);
    setError(pbRes.status === "rejected" ? errorText(pbRes.reason, "Playbooks could not be loaded") : null);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <PlaybookApprovalQueue refreshKey={queueKey} />

      {error && <ErrorNote message={error} onRetry={load} />}
      {loading && playbooks.length === 0 && <SkeletonRows rows={4} height={90} />}
      {!loading && !error && playbooks.length === 0 && (
        <Card>
          <EmptyState title="No playbooks configured" hint="An admin can add one with POST /api/playbooks/." />
        </Card>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(2,1fr)", gap: 16 }}>
        {playbooks.map((pb, idx) => {
          const color = CARD_COLORS[idx % CARD_COLORS.length];
          const steps = playbookSteps(pb);
          return (
            <Card key={pb.id} glow={color} style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 12 }}>
                <div>
                  <div style={{ color, fontWeight: 700, fontSize: 14, letterSpacing: 1 }}>{pb.name}</div>
                  <div style={{ color: C.muted, fontSize: 10, marginTop: 2 }}>
                    {pb.category} · {steps.length} step{steps.length === 1 ? "" : "s"}
                    {pb.description ? ` · ${pb.description}` : ""}
                  </div>
                </div>
                <Badge label={pb.is_active ? "ACTIVE" : "DISABLED"} color={pb.is_active ? C.green : C.dim} />
              </div>
              <div style={{ flex: 1 }}>
                {steps.map((s, i) => {
                  const destructive = isDestructiveAction(s.action);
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
              </div>
              <PlaybookDispatchForm
                playbook={pb}
                incidents={incidents}
                assets={assets}
                source="SocPlaybooksTab"
                onDispatched={() => setQueueKey((k) => k + 1)}
              />
            </Card>
          );
        })}
      </div>
    </div>
  );
}

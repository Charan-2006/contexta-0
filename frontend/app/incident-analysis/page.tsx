"use client";

import React, { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Shield } from "lucide-react";
import IncidentAnalysisPanel from "@/components/dashboard/IncidentAnalysisPanel";

const C = {
  bg: "#060B1A",
  surface: "#0B1224",
  card: "#121A33",
  border: "rgba(99,102,241,0.25)",
  border2: "rgba(99,102,241,0.35)",
  text: "#E6EDF8",
  muted: "#9FB2D4",
  dim: "#7F93B8",
  accent: "#22D3EE",
  cyan: "#22D3EE",
};

function IncidentAnalysisContent() {
  const searchParams = useSearchParams();
  const incidentFromQuery = searchParams.get("id") || "";
  const [incidentIdInput, setIncidentIdInput] = useState(incidentFromQuery);

  const incidentId = useMemo(() => incidentIdInput.trim(), [incidentIdInput]);

  return (
    <div style={{ background: C.bg }} className="min-h-screen text-slate-100 p-6">
      <div className="mx-auto w-full max-w-4xl space-y-4">
        {/* Navigation header */}
        <div className="flex items-center justify-between pb-2 border-b border-indigo-500/20">
          <Link
            href="/"
            style={{
              background: C.surface,
              border: `1px solid ${C.border}`,
              color: C.accent,
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-mono tracking-wider hover:brightness-125 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>RETURN TO SOC OVERVIEW</span>
          </Link>

          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-cyan-400" />
            <span className="font-mono text-xs tracking-widest font-bold text-white">
              CONTEXTA MULTI-AGENT CORRELATION
            </span>
          </div>
        </div>

        {/* Query Input Card */}
        <div
          style={{
            background: C.card,
            border: `1px solid ${C.border}`,
            borderRadius: 8,
            padding: 16,
          }}
        >
          <div className="text-white text-xs font-bold tracking-widest uppercase font-mono mb-1">
            TARGET INCIDENT IDENTIFIER
          </div>
          <p style={{ color: C.muted, fontSize: 11 }}>
            Input any active incident UUID or catalog reference to invoke the 5-agent parallel pipeline.
          </p>

          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              value={incidentIdInput}
              onChange={(e) => setIncidentIdInput(e.target.value)}
              placeholder="e.g. 72289243-872d-48f1-9190-6faecfc821f0"
              style={{
                background: C.surface,
                borderColor: C.border2,
                color: C.text,
              }}
              className="w-full rounded border px-3 py-2 text-xs font-mono shadow-inner outline-none focus:border-cyan-400 transition"
            />
            <div
              style={{ color: C.dim }}
              className="text-[11px] font-mono shrink-0 whitespace-nowrap"
            >
              Invokes <span className="text-cyan-400">POST /api/agents/analyze/{`{id}`}</span>
            </div>
          </div>
        </div>

        <IncidentAnalysisPanel incidentId={incidentId} />
      </div>
    </div>
  );
}

export default function IncidentAnalysisPage() {
  return (
    <Suspense
      fallback={
        <div style={{ background: C.bg }} className="min-h-screen p-6 text-slate-400 font-mono text-xs">
          INITIALIZING TELEMETRY...
        </div>
      }
    >
      <IncidentAnalysisContent />
    </Suspense>
  );
}

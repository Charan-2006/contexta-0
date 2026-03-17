 "use client";

import React, { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import IncidentAnalysisPanel from "@/components/dashboard/IncidentAnalysisPanel";

function IncidentAnalysisContent() {
  const searchParams = useSearchParams();
  const incidentFromQuery = searchParams.get("id") || "";
  const [incidentIdInput, setIncidentIdInput] = useState(incidentFromQuery);

  const incidentId = useMemo(() => incidentIdInput.trim(), [incidentIdInput]);

  return (
    <div className="min-h-screen bg-slate-50 p-6 text-slate-900 dark:bg-slate-950 dark:text-slate-50">
      <div className="mx-auto w-full max-w-3xl space-y-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h1 className="text-base font-semibold">Incident Analysis (Preview)</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Enter an incident id to test the multi-agent analysis panel.
          </p>

          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              value={incidentIdInput}
              onChange={(e) => setIncidentIdInput(e.target.value)}
              placeholder="INC-123"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-200 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50 dark:focus:border-sky-500 dark:focus:ring-sky-900/40"
            />
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Calls <span className="font-mono">POST /api/v1/incidents/{`{id}`}/analyze</span>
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
    <Suspense fallback={<div className="min-h-screen bg-slate-50 p-6 text-slate-900 dark:bg-slate-950 dark:text-slate-50" />}>
      <IncidentAnalysisContent />
    </Suspense>
  );
}


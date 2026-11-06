"use client";

import { useState, useEffect } from "react";
import { X, Play, Clock, CheckCircle2 } from "lucide-react";
import { Playbook } from "../utils/playbooks";

interface PlaybookModalProps {
  isOpen: boolean;
  onClose: () => void;
  playbook: Playbook | null;
  onMitigate: () => void;
}

const C = {
  surface: "#0B1224",
  card: "#121A33",
  border: "rgba(99,102,241,0.25)",
  border2: "rgba(99,102,241,0.35)",
  text: "#E6EDF8",
  muted: "#9FB2D4",
  dim: "#7F93B8",
  accent: "#22D3EE",
  cyan: "#22D3EE",
  indigo: "#6366F1",
  purple: "#A78BFA",
  green: "#22C55E",
  warning: "#F59E0B",
  red: "#EF4444",
};

export default function PlaybookModal({
  isOpen,
  onClose,
  playbook,
  onMitigate,
}: PlaybookModalProps) {
  const [completedSteps, setCompletedSteps] = useState<number[]>([]);

  useEffect(() => {
    if (isOpen) {
      setCompletedSteps([]);
    }
  }, [isOpen, playbook]);

  const toggleStep = (order: number) => {
    setCompletedSteps((prev) =>
      prev.includes(order) ? prev.filter((o) => o !== order) : [...prev, order]
    );
  };

  if (!isOpen || !playbook) return null;

  const manualSteps = playbook ? playbook.steps.filter((s) => s.action_type === "manual") : [];
  const allManualStepsCompleted = manualSteps.every((s) => completedSteps.includes(s.order));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div
        style={{
          background: C.surface,
          border: `1px solid ${C.border2}`,
          boxShadow: "0 0 50px rgba(34,211,238,0.15)",
        }}
        className="rounded-xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden text-white font-sans"
      >
        {/* Header */}
        <div
          style={{
            background: C.surface,
            borderBottom: `1px solid ${C.border}`,
          }}
          className="flex items-center justify-between p-4 px-6 shrink-0"
        >
          <div className="flex items-center gap-3">
            <div
              style={{
                background: "rgba(34,211,238,0.15)",
                border: "1px solid rgba(34,211,238,0.4)",
              }}
              className="p-2 rounded-lg text-cyan-400"
            >
              <Play className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-widest uppercase text-white font-mono flex items-center gap-2">
                <span>{playbook.name}</span>
                <span
                  style={{
                    background: "rgba(167,139,250,0.18)",
                    border: "1px solid rgba(167,139,250,0.5)",
                    color: "#A78BFA",
                  }}
                  className="px-2 py-0.5 rounded text-[10px] font-mono font-bold"
                >
                  v{playbook.version}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {playbook.description}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Steps List */}
        <div
          style={{ background: "#060B1A" }}
          className="flex-1 overflow-y-auto p-6 space-y-4"
        >
          <div className="space-y-3 font-mono">
            {playbook.steps.map((step) => {
              const isCompleted = completedSteps.includes(step.order);
              return (
                <div
                  key={step.order}
                  style={{
                    background: isCompleted ? "rgba(34,197,94,0.06)" : C.card,
                    border: `1px solid ${isCompleted ? "rgba(34,197,94,0.35)" : C.border}`,
                  }}
                  className="p-3.5 rounded-lg flex items-start justify-between gap-4 transition"
                >
                  <div className="flex items-start gap-3">
                    <span
                      style={{
                        background: isCompleted ? "rgba(34,197,94,0.2)" : `${C.accent}22`,
                        border: `1px solid ${isCompleted ? "rgba(34,197,94,0.5)" : `${C.accent}55`}`,
                        color: isCompleted ? C.green : C.accent,
                      }}
                      className="w-6 h-6 rounded flex items-center justify-center text-xs font-bold shrink-0 mt-0.5"
                    >
                      {step.order}
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-xs font-semibold ${
                            isCompleted ? "line-through text-slate-400" : "text-white"
                          }`}
                        >
                          {step.name}
                        </span>
                        {step.required && (
                          <span className="text-[10px] text-red-400 font-bold">*REQUIRED</span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5 font-sans">
                        {step.description}
                      </p>
                      {step.automation_script && (
                        <div
                          style={{
                            background: C.surface,
                            border: `1px solid ${C.border}`,
                            color: C.cyan,
                          }}
                          className="mt-1.5 px-2 py-0.5 rounded text-[10px] inline-block font-mono"
                        >
                          Script: {step.automation_script}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1.5 shrink-0 text-right">
                    <div className="flex items-center gap-1 text-[11px] text-slate-400">
                      <Clock className="w-3.5 h-3.5" />
                      <span>{step.timeout_minutes}m</span>
                    </div>
                    <span
                      style={{
                        background: step.action_type === "automated" ? "rgba(34,197,94,0.15)" : "rgba(245,158,11,0.15)",
                        border: `1px solid ${step.action_type === "automated" ? "rgba(34,197,94,0.4)" : "rgba(245,158,11,0.4)"}`,
                        color: step.action_type === "automated" ? C.green : C.warning,
                      }}
                      className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider"
                    >
                      {step.action_type}
                    </span>
                    {step.action_type === "manual" && (
                      <label className="flex items-center gap-1.5 text-[10px] text-slate-300 mt-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isCompleted}
                          onChange={() => toggleStep(step.order)}
                          className="accent-cyan-400 w-3.5 h-3.5"
                        />
                        <span>Completed</span>
                      </label>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            background: C.surface,
            borderTop: `1px solid ${C.border}`,
          }}
          className="p-4 px-6 shrink-0 flex justify-end gap-2.5 font-mono"
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              background: C.card,
              border: `1px solid ${C.border}`,
              color: C.muted,
            }}
            className="px-4 py-1.5 rounded text-xs font-semibold hover:text-white transition"
          >
            DISMISS
          </button>
          <button
            type="button"
            disabled={!allManualStepsCompleted}
            onClick={onMitigate}
            style={{
              background: allManualStepsCompleted ? `${C.green}22` : "rgba(127,147,184,0.15)",
              border: `1px solid ${allManualStepsCompleted ? `${C.green}66` : C.border}`,
              color: allManualStepsCompleted ? C.green : C.dim,
              cursor: allManualStepsCompleted ? "pointer" : "not-allowed",
            }}
            className="px-4 py-1.5 rounded text-xs font-bold tracking-wider hover:brightness-125 transition flex items-center gap-1.5"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>DISPATCH PLAYBOOK</span>
          </button>
        </div>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { mlApi, type MlHealth, type MlModelTelemetry } from "@/lib/api";
import { errorText } from "@/lib/errors";
import SocMlInferenceTest from "./SocMlInferenceTest";
import { Badge, ErrorNote, SkeletonRows } from "./SocPrimitives";
import { C } from "./types";

export const ML_METRIC_LABELS: ReadonlyArray<readonly [keyof MlModelTelemetry, string]> = [
  ["accuracy", "Accuracy"],
  ["f1_weighted", "F1 (weighted)"],
  ["roc_auc_ovr", "ROC-AUC (OvR)"],
  ["roc_auc", "ROC-AUC"],
  ["pr_auc", "PR-AUC"],
  ["f1_binary", "F1"],
  ["precision_binary", "Precision"],
  ["recall_binary", "Recall"],
  ["false_positive_rate", "False-positive rate"],
];

export const ML_MODEL_COLORS: Record<string, string> = {
  intrusion_xgb: C.green,
  anomaly_iforest: C.orange,
  vuln_exploit_gb: C.purple,
};

export const ML_MODEL_SHORT: Record<string, string> = {
  intrusion_xgb: "XGBOOST INTRUSION",
  anomaly_iforest: "ISOLATION FOREST",
  vuln_exploit_gb: "VULN EXPLOITABILITY",
};

export const ML_HEADLINE_METRIC: Record<string, keyof MlModelTelemetry> = {
  intrusion_xgb: "accuracy",
  anomaly_iforest: "roc_auc",
  vuln_exploit_gb: "roc_auc",
};

export const fmtPct = (v: unknown): string =>
  typeof v === "number" ? `${(v * 100).toFixed(2)}%` : "—";

export const fmtInt = (v: unknown): string =>
  typeof v === "number" ? v.toLocaleString() : "—";

interface SocMlModelsPanelProps {
  health?: MlHealth | null;
  error?: string | null;
  compact?: boolean;
  autoLoad?: boolean;
  /** When set, shows the live test-inference controls; called after each prediction. */
  onInference?: () => void;
}

export default function SocMlModelsPanel({
  health: controlledHealth,
  error: controlledError,
  compact = false,
  autoLoad = false,
  onInference,
}: SocMlModelsPanelProps) {
  const [internalHealth, setInternalHealth] = useState<MlHealth | null>(null);
  const [internalError, setInternalError] = useState<string | null>(null);

  useEffect(() => {
    if (!autoLoad || controlledHealth !== undefined) return;
    let cancelled = false;
    mlApi
      .health()
      .then((res) => {
        if (!cancelled) {
          setInternalHealth(res);
          setInternalError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setInternalError(errorText(err, "ML health endpoint unreachable"));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [autoLoad, controlledHealth]);

  const health = controlledHealth !== undefined ? controlledHealth : internalHealth;
  const error = controlledError !== undefined ? controlledError : internalError;

  if (error && !health) {
    return <ErrorNote message={`No model metrics to show. ${error}`} />;
  }
  if (!health) {
    return <SkeletonRows rows={3} height={72} />;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {onInference && <SocMlInferenceTest onInference={onInference} />}
      {(health.models || []).map((m) => {
        const color = ML_MODEL_COLORS[m.key] || C.cyan;
        const metrics = ML_METRIC_LABELS.filter(([k]) => typeof m[k] === "number");
        return (
          <div
            key={m.key}
            style={{
              padding: "8px 10px",
              background: C.surface,
              borderRadius: 4,
              borderLeft: `2px solid ${color}`,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
              <span style={{ color, fontSize: 12 }}>{m.name || m.key}</span>
              <Badge label={m.loaded ? "LOADED" : "NOT LOADED"} color={m.loaded ? C.green : C.red} />
            </div>
            <div style={{ color: C.muted, fontSize: 10, marginTop: 2 }}>
              {m.dataset || "dataset unknown"} · train {fmtInt(m.train_rows)} · test {fmtInt(m.test_rows)}
            </div>
            {m.load_error && <div style={{ color: C.red, fontSize: 10, marginTop: 2 }}>{m.load_error}</div>}
            {metrics.length > 0 && (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: compact ? "1fr 1fr" : "1fr 1fr 1fr",
                  gap: "2px 10px",
                  marginTop: 6,
                }}
              >
                {metrics.map(([k, label]) => (
                  <div key={String(k)} style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                    <span style={{ color: C.muted, fontSize: 10 }}>{label}</span>
                    <span
                      style={{
                        color: C.text,
                        fontSize: 10,
                        fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
                      }}
                    >
                      {fmtPct(m[k])}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
      <div style={{ color: C.dim, fontSize: 10, lineHeight: 1.5 }}>
        Held-out test metrics recorded at training time
        {health.trained_at ? ` (${new Date(health.trained_at).toLocaleString()})` : ""}. Live drift monitoring:{" "}
        {health.drift_monitoring || "not implemented"}.
      </div>
    </div>
  );
}

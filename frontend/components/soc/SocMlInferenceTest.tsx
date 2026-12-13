"use client";

import { useState } from "react";
import { useToast } from "@/components/common/Toast";
import { mlApi, type FlowFeatures } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { C } from "./types";

const MONO = "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace";

/** Per-class medians from the UNSW-NB15 training set (Normal and Generic attack). */
const BENIGN_FLOW: FlowFeatures = {
  dur: 0.0386, spkts: 12, dpkts: 10, sbytes: 1470, dbytes: 1112, rate: 1382.26, sttl: 31, dttl: 29, sload: 431327.66,
  smean: 73, dmean: 89, ct_srv_src: 4, ct_state_ttl: 0, ct_dst_ltm: 3, ct_src_dport_ltm: 1, ct_dst_sport_ltm: 1,
  synack: 0.0005, tcprtt: 0.0006, proto: "tcp", service: "-", state: "FIN",
};
const ATTACK_FLOW: FlowFeatures = {
  dur: 0, spkts: 2, dpkts: 0, sbytes: 114, dbytes: 0, rate: 125000, sttl: 254, dttl: 0, sload: 57000000, smean: 57,
  dmean: 0, ct_srv_src: 26, ct_state_ttl: 2, ct_dst_ltm: 17, ct_src_dport_ltm: 16, ct_dst_sport_ltm: 16,
  proto: "udp", service: "dns", state: "INT",
};
const SAMPLE_VULN = { epss: 0.92, epss_percentile: 0.99, cvss_score: 9.8 };

interface Outcome {
  title: string;
  lines: Array<[string, string]>;
  color: string;
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

async function runFlow(features: FlowFeatures): Promise<Outcome> {
  const r = await mlApi.predictFlow(features);
  return {
    title: `${r.predicted_class}${r.is_attack ? " (attack)" : " (not an attack)"}`,
    lines: [
      ["XGBoost confidence", pct(r.confidence)],
      ["Isolation Forest", r.anomaly_score === null ? "not loaded" : `${pct(r.anomaly_score)}${r.is_anomaly ? " · anomaly" : " · normal"}`],
    ],
    color: r.is_attack ? C.red : C.green,
  };
}

async function runVulnerability(): Promise<Outcome> {
  const r = await mlApi.predictVulnerability(SAMPLE_VULN);
  return {
    title: `${r.risk_tier.toUpperCase()} exploitability`,
    lines: [
      ["Relative score", pct(r.exploit_probability)],
      ["Above KEV threshold", `${r.predicted_kev ? "yes" : "no"} (${pct(r.threshold)})`],
    ],
    color: r.risk_tier === "critical" || r.risk_tier === "high" ? C.red : C.warning,
  };
}

const TESTS: ReadonlyArray<{ id: string; label: string; endpoint: string; run: () => Promise<Outcome> }> = [
  { id: "attack", label: "Attack flow", endpoint: "/api/ml/predict", run: () => runFlow(ATTACK_FLOW) },
  { id: "benign", label: "Normal flow", endpoint: "/api/ml/predict", run: () => runFlow(BENIGN_FLOW) },
  { id: "vulnerability", label: "Vulnerability", endpoint: "/api/ml/predict-vulnerability", run: runVulnerability },
];

/** Sends a sample input to the live models and shows what they return. */
export default function SocMlInferenceTest({ onInference }: { onInference?: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<(Outcome & { endpoint: string; ms: number }) | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = async (test: (typeof TESTS)[number]) => {
    setBusy(test.id);
    setError(null);
    const began = performance.now();
    try {
      const result = await test.run();
      setOutcome({ ...result, endpoint: test.endpoint, ms: Math.round(performance.now() - began) });
      onInference?.();
    } catch (err) {
      setOutcome(null);
      setError(errorText(err, "Inference failed"));
      toast.error(err, "Inference failed");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div data-testid="ml-inference" style={{ background: C.surface, border: `1px solid ${C.cyan}33`, borderRadius: 6, padding: "10px 12px" }}>
      <div style={{ color: C.text, fontSize: 11, fontWeight: 600 }}>Run a live test inference</div>
      <div style={{ color: C.dim, fontSize: 10, margin: "2px 0 8px" }}>
        Sends a sample input to the loaded models. Flow samples are class medians from UNSW-NB15.
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {TESTS.map((t) => (
          <button
            key={t.id}
            type="button"
            disabled={busy !== null}
            onClick={() => start(t)}
            style={{
              background: `${C.cyan}18`, border: `1px solid ${C.cyan}55`, color: C.cyan, borderRadius: 4, padding: "5px 10px",
              fontSize: 11, fontWeight: 600, cursor: busy ? "wait" : "pointer", opacity: busy && busy !== t.id ? 0.5 : 1,
            }}
          >
            {busy === t.id ? "Running…" : t.label}
          </button>
        ))}
      </div>
      {error && <div role="alert" style={{ color: C.red, fontSize: 11, marginTop: 8 }}>{error}</div>}
      {outcome && (
        <div role="status" data-testid="ml-inference-result" style={{ marginTop: 10, borderTop: `1px solid ${C.border}`, paddingTop: 8 }}>
          <div style={{ color: outcome.color, fontSize: 13, fontWeight: 700 }}>{outcome.title}</div>
          {outcome.lines.map(([k, v]) => (
            <div key={k} style={{ display: "flex", justifyContent: "space-between", fontSize: 11, marginTop: 2 }}>
              <span style={{ color: C.muted }}>{k}</span>
              <span style={{ color: C.text, fontFamily: MONO }}>{v}</span>
            </div>
          ))}
          <div style={{ color: C.dim, fontSize: 10, marginTop: 4 }}>
            POST {outcome.endpoint} · {outcome.ms} ms round trip
          </div>
        </div>
      )}
    </div>
  );
}

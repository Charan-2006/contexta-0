"use client";

import { playbooksApi } from "@/lib/api";
import { Badge, Card } from "./SocPrimitives";
import { C } from "./types";

const STATIC_PLAYBOOKS = [
  {
    name: "DDoS Mitigation",
    trigger: "DDoS detection, >1000 pkt/s",
    color: C.red,
    steps: [
      { step: "Detect", action: "XGBoost intrusion classifier predicts DoS (UNSW-NB15 class)", auto: true },
      { step: "Rate Limit", action: "Apply iptables rate limit on src_ip", auto: true },
      { step: "Block", action: "Null route attacker IP at border firewall", auto: true },
      { step: "Notify", action: "Alert NOC via PagerDuty + Slack", auto: true },
      { step: "Review", action: "Human analyst reviews block list", auto: false },
    ],
  },
  {
    name: "BruteForce Response",
    trigger: ">5 failed auth in 60 seconds",
    color: C.orange,
    steps: [
      { step: "Detect", action: "SIEM rule flags repeated auth failures (brute_force logs)", auto: true },
      { step: "Lock", action: "Temporarily lock targeted account (15 min)", auto: true },
      { step: "Block IP", action: "Add src_ip to blocklist", auto: true },
      { step: "Reset", action: "Force credential reset on affected account", auto: true },
      { step: "Audit", action: "Log to blockchain ledger for compliance", auto: true },
    ],
  },
  {
    name: "Infiltration Isolation",
    trigger: "Lateral movement detected",
    color: C.purple,
    steps: [
      { step: "Detect", action: "UEBA flags abnormal internal access pattern", auto: true },
      { step: "Isolate", action: "Move compromised host to quarantine VLAN", auto: true },
      { step: "Kill", action: "Terminate malicious process (PID)", auto: true },
      { step: "Escalate", action: "Dispatch Forensic Investigator agent", auto: true },
      { step: "Report", action: "SOC analyst approval required for re-admission", auto: false },
    ],
  },
  {
    name: "Ransomware Containment",
    trigger: "Bulk file encryption detected",
    color: C.yellow,
    steps: [
      { step: "Detect", action: "Isolation Forest flags anomalous flow (is_anomaly)", auto: true },
      { step: "Snapshot", action: "Immediately snapshot all affected volumes", auto: true },
      { step: "Isolate", action: "Network isolate all affected hosts", auto: true },
      { step: "Preserve", action: "Freeze memory dump for forensics", auto: true },
      { step: "Recover", action: "Initiate backup restore procedure", auto: false },
    ],
  },
];

export default function SocPlaybooksTab() {
  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2,1fr)", gap: 16 }}>
        {STATIC_PLAYBOOKS.map((pb) => (
          <Card key={pb.name} glow={pb.color} className="ctx-card-hover">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <div>
                <div style={{ color: pb.color, fontWeight: 700, fontSize: 14, letterSpacing: 1 }}>{pb.name}</div>
                <div style={{ color: C.muted, fontSize: 10, marginTop: 2 }}>Trigger: {pb.trigger}</div>
              </div>
              <Badge label="ACTIVE" color={C.green} />
            </div>
            {pb.steps.map((s, i) => (
              <div key={i} style={{ display: "flex", gap: 10, marginBottom: 8, alignItems: "flex-start" }}>
                <div
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: "50%",
                    background: `${pb.color}22`,
                    border: `1px solid ${pb.color}55`,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 10,
                    color: pb.color,
                    flexShrink: 0,
                  }}
                >
                  {i + 1}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: C.text, fontSize: 12 }}>{s.step}</span>
                    <Badge label={s.auto ? "AUTO" : "MANUAL"} color={s.auto ? C.green : C.yellow} />
                  </div>
                  <div style={{ color: C.muted, fontSize: 11 }}>{s.action}</div>
                </div>
              </div>
            ))}
            <button
              onClick={async () => {
                try {
                  const res = await playbooksApi.list();
                  const targetPb = res?.[0]?.id;
                  if (!targetPb) {
                    throw new Error("No playbooks available to execute.");
                  }
                  await playbooksApi.execute(targetPb, {
                    parameters: { target: pb.name },
                  });
                  alert(`Playbook "${pb.name}" executed successfully! Audit ledger entry created.`);
                } catch (err: unknown) {
                  const msg = err instanceof Error ? err.message : "Unknown error";
                  alert(`Failed to execute playbook "${pb.name}": ${msg}`);
                }
              }}
              style={{
                marginTop: 12,
                width: "100%",
                padding: "8px 12px",
                background: `${pb.color}18`,
                border: `1px solid ${pb.color}55`,
                color: pb.color,
                borderRadius: 6,
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: 1,
                cursor: "pointer",
                fontFamily: "'JetBrains Mono', monospace",
              }}
            >
              ▶ EXECUTE PLAYBOOK
            </button>
          </Card>
        ))}
      </div>
    </div>
  );
}

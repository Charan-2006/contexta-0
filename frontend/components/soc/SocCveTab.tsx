"use client";

import { Badge, Card, EmptyState, ErrorNote, Label, MiniBar, SkeletonRows, StatBox } from "./SocPrimitives";
import { C, SEV_COLORS, type CveItem, type CveStats } from "./types";

export default function SocCveTab({
  cves,
  cveStats,
  loading,
  error,
}: {
  cves: CveItem[];
  cveStats: CveStats;
  loading: boolean;
  error: string | null;
}) {
  return (
    <div>
      <div style={{ display: "flex", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
        <StatBox
          label="CVEs TRACKED"
          value={cveStats.total || cves.length}
          color="#62E8FF"
          labelColor="#9AF2FF"
          subColor="#62E8FF"
        />
        <StatBox
          label="CISA KEV"
          value={cveStats.kev || cves.filter((c) => c.kev).length}
          sub="Known exploited"
          color="#7C5CFF"
          labelColor="#B4A4FF"
          subColor="#7C5CFF"
        />
        <StatBox
          label="CRITICAL"
          value={cveStats.critical || cves.filter((c) => c.severity === "CRITICAL").length}
          color="#FFC857"
          labelColor="#FFE08F"
          subColor="#FFC857"
        />
        <StatBox
          label="HIGH"
          value={cveStats.high || cves.filter((c) => c.severity === "HIGH").length}
          sub="CVSS 7.0-8.9"
          color="#4CFFB8"
          labelColor="#8AFFD1"
          subColor="#4CFFB8"
        />
      </div>
      <Card glow={C.purple}>
        <Label color={C.purple}>CVE INTELLIGENCE FEED — CISA KEV + NVD</Label>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1.5fr 1fr 0.8fr 0.5fr 1fr 2.5fr",
            gap: "0 12px",
            color: C.muted,
            fontSize: 10,
            letterSpacing: 1,
            padding: "4px 0",
            borderBottom: `1px solid ${C.border}`,
            marginBottom: 4,
          }}
        >
          <span>CVE ID</span>
          <span>PRODUCT</span>
          <span>CVSS</span>
          <span>KEV</span>
          <span>SEVERITY</span>
          <span>DESCRIPTION</span>
        </div>
        <div style={{ maxHeight: 500, overflowY: "auto" }}>
          {loading && <SkeletonRows rows={10} height={28} />}
          {error && <div style={{ marginTop: 8 }}><ErrorNote message={error} /></div>}
          {!loading && !error && cves.length === 0 && (
            <EmptyState title="No CVEs tracked" hint="The scheduler imports CISA KEV and NVD data, or an analyst can run POST /api/cves/collect/kev." />
          )}
          {cves.map((c) => (
            <div
              key={c.id}
              className="ctx-row"
              style={{
                display: "grid",
                gridTemplateColumns: "1.5fr 1fr 0.8fr 0.5fr 1fr 2.5fr",
                gap: "0 12px",
                padding: "6px 0",
                borderBottom: `1px solid ${C.border}`,
                alignItems: "center",
              }}
            >
              <span
                style={{
                  color: C.yellow,
                  fontSize: 11,
                  fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
                }}
              >
                {c.id}
              </span>
              <span style={{ color: C.text, fontSize: 11 }}>{c.product}</span>
              <div>
                <span
                  style={{
                    color: c.cvss >= 9 ? C.red : c.cvss >= 7 ? C.orange : C.yellow,
                    fontFamily: "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace",
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  {c.cvss}
                </span>
                <MiniBar
                  value={c.cvss}
                  max={10}
                  color={c.cvss >= 9 ? C.red : c.cvss >= 7 ? C.orange : C.yellow}
                  height={3}
                />
              </div>
              <span style={{ color: c.kev ? C.red : C.muted, fontSize: 10, fontWeight: 700 }}>
                {c.kev ? "KEV" : "—"}
              </span>
              <Badge label={c.severity} color={SEV_COLORS[c.severity] || C.cyan} />
              <span style={{ color: C.muted, fontSize: 10 }}>{c.desc}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

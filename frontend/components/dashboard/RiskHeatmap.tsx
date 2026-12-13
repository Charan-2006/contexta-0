"use client";

import { useCallback, useEffect, useState } from "react";
import { risksApi } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { EmptyState, ErrorNote, SkeletonRows } from "@/components/soc/SocPrimitives";

interface RiskAsset {
  id: string;
  name: string;
  asset: string | null;
  bwvs_score: number;
}

const C = {
  bg:      "#060B1A",
  surface: "#0B1224",
  card:    "#121A33",
  border:  "rgba(99,102,241,0.25)",
  border2: "rgba(99,102,241,0.35)",
  text:    "#E6EDF8",
  muted:   "#9FB2D4",
  dim:     "#7F93B8",
  accent:  "#22D3EE",
  green:   "#10B981", // More vibrant emerald
  yellow:  "#F59E0B", // More vibrant amber
  orange:  "#F97316", // More vibrant orange
  red:     "#EF4444", // More vibrant red
} as const;

const scoreColor = (score: number) => {
  if (score >= 80) return C.red;
  if (score >= 60) return C.orange;
  if (score >= 40) return C.yellow;
  return C.green;
};

export default function RiskHeatmap() {
  const [assets, setAssets] = useState<RiskAsset[]>([]);
  const [loading, setLoading] = useState(true);

  const [error, setError] = useState<string | null>(null);

  const fetchHeatmap = useCallback(async () => {
    setLoading(true);
    try {
      const { risks } = await risksApi.getTop10();
      setAssets(
        risks.map((r) => ({
          id: r.id,
          name: r.title,
          asset: r.asset_data?.name ? String(r.asset_data.name) : null,
          bwvs_score: Math.round(r.bwvs_score),
        }))
      );
      setError(null);
    } catch (err) {
      setError(errorText(err, "Risk scores could not be loaded"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchHeatmap();
  }, [fetchHeatmap]);

  const sorted = [...assets].sort((a, b) => b.bwvs_score - a.bwvs_score);
  const mono = "'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace";

  return (
    <div
      className="ctx-card-hover"
      style={{
        background: `linear-gradient(135deg, ${C.card} 0%, ${C.surface} 100%)`,
        border: `1px solid ${C.border}`,
        borderRadius: 12,
        padding: "24px",
        boxShadow: "0 8px 32px rgba(0,0,0,0.4)",
        position: "relative",
        overflow: "hidden",
        marginBottom: 24,
      }}
    >
      {/* Background Accent Glow */}
      <div style={{ position: "absolute", top: -50, right: -50, width: 200, height: 200, background: `${C.accent}08`, borderRadius: "50%", filter: "blur(60px)" }} />

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20, position: "relative", zIndex: 1 }}>
        <div>
          <div style={{ color: C.text, fontSize: 13, fontWeight: 800, letterSpacing: 2, display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ width: 12, height: 3, background: C.accent, display: "inline-block" }} />
            TOP 10 RISKS BY BWVS
          </div>
          <div style={{ color: C.dim, fontSize: 10, marginTop: 4, letterSpacing: 0.5, fontWeight: 500 }}>
            Highest calculated Business-Weighted Vulnerability Scores, 0-100
          </div>
        </div>

        <div style={{ display: "flex", gap: 16 }}>
          {[
            { label: "LOW", color: C.green },
            { label: "MID", color: C.yellow },
            { label: "HIGH", color: C.orange },
            { label: "CRIT", color: C.red },
          ].map((l) => (
            <div key={l.label} style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <div style={{ width: 6, height: 6, borderRadius: "50%", background: l.color, boxShadow: `0 0 8px ${l.color}` }} />
              <span style={{ fontSize: 9, color: C.muted, fontWeight: 700, letterSpacing: 0.5 }}>{l.label}</span>
            </div>
          ))}
        </div>
      </div>

      {loading ? (
        <SkeletonRows rows={2} height={90} />
      ) : error ? (
        <ErrorNote message={error} onRetry={fetchHeatmap} />
      ) : sorted.length === 0 ? (
        <EmptyState title="No risks calculated yet" hint="Risks appear when a tracked CVE matches an asset's software." />
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))",
            gap: "12px",
            position: "relative",
            zIndex: 1,
          }}
        >
          {sorted.map((asset) => {
            const color = scoreColor(asset.bwvs_score);
            return (
              <div
                key={asset.id}
                style={{
                  background: "rgba(255,255,255,0.02)",
                  border: `1px solid ${C.border}`,
                  borderRadius: 8,
                  padding: "16px 12px",
                  textAlign: "left",
                  transition: "all 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  minHeight: "90px",
                  backdropFilter: "blur(4px)",
                }}
                className="heatmap-block"
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = "rgba(255,255,255,0.05)";
                  e.currentTarget.style.borderColor = color;
                  e.currentTarget.style.transform = "translateY(-2px)";
                  e.currentTarget.style.boxShadow = `0 4px 15px ${color}15`;
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = "rgba(255,255,255,0.02)";
                  e.currentTarget.style.borderColor = C.border;
                  e.currentTarget.style.transform = "translateY(0)";
                  e.currentTarget.style.boxShadow = "none";
                }}
              >
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                    <div style={{ 
                      fontSize: 18, 
                      fontWeight: 900, 
                      color: color, 
                      fontFamily: mono,
                      textShadow: `0 0 10px ${color}40`,
                    }}>
                      {asset.bwvs_score}
                    </div>
                    <div style={{ 
                      width: 14, 
                      height: 14, 
                      borderRadius: 4, 
                      background: `${color}20`, 
                      border: `1px solid ${color}40`,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 8,
                      color: color
                    }}>
                      {asset.bwvs_score > 70 ? "!" : ""}
                    </div>
                  </div>
                  <div style={{ 
                    color: C.text, 
                    fontSize: 10, 
                    fontWeight: 700, 
                    lineHeight: 1.3,
                    letterSpacing: 0.3,
                    wordBreak: "break-word"
                  }}>
                    {asset.name}
                  </div>
                  {asset.asset && <div style={{ color: C.muted, fontSize: 9, marginTop: 3 }}>{asset.asset}</div>}
                </div>

                <div style={{ marginTop: 8 }}>
                  <div style={{ width: "100%", height: 2, background: "rgba(255,255,255,0.05)", borderRadius: 1 }}>
                    <div style={{ width: `${asset.bwvs_score}%`, height: "100%", background: color, borderRadius: 1, boxShadow: `0 0 5px ${color}` }} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CSS for custom classes if needed, but we keep it inline-heavy as requested */}
      <style>{`
        .heatmap-block:hover {
          z-index: 10;
        }
      `}</style>
    </div>
  );
}

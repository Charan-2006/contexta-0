"use client";

import React, { useEffect, useState } from "react";
import { apiClient } from "@/lib/api";

interface RiskData {
  risk_level: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | "UNASSESSED";
  bwvs_score: number | null;
}

interface AssetRiskBadgeProps {
  assetId?: string;
  score?: number | null;
  level?: RiskData["risk_level"];
}

const C = {
  green: "#10B981",
  yellow: "#F59E0B",
  orange: "#F97316",
  red: "#EF4444",
  muted: "#9FB2D4",
  text: "#E6EDF8",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const riskCache = new Map<string, RiskData>();

const scoreToLevel = (score: number): RiskData["risk_level"] => {
  if (score >= 80) return "CRITICAL";
  if (score >= 60) return "HIGH";
  if (score >= 40) return "MEDIUM";
  return "LOW";
};

const getRiskColor = (level: string) => {
  switch (level?.toUpperCase()) {
    case "CRITICAL":
      return C.red;
    case "HIGH":
      return C.orange;
    case "MEDIUM":
      return C.yellow;
    case "LOW":
      return C.green;
    default:
      return C.muted;
  }
};

export default function AssetRiskBadge({ assetId, score, level }: AssetRiskBadgeProps) {
  const [resolved, setResolved] = useState<RiskData | null>(() => {
    if (typeof score === "number" && !Number.isNaN(score)) {
      return { bwvs_score: Math.round(score), risk_level: level || scoreToLevel(score) };
    }
    if (assetId && riskCache.has(assetId)) {
      return riskCache.get(assetId) || null;
    }
    return null;
  });

  useEffect(() => {
    if (typeof score === "number" && !Number.isNaN(score)) {
      setResolved({ bwvs_score: Math.round(score), risk_level: level || scoreToLevel(score) });
      return;
    }
    if (!assetId || !UUID_RE.test(assetId.trim())) {
      setResolved({ bwvs_score: null, risk_level: level || "UNASSESSED" });
      return;
    }
    if (riskCache.has(assetId)) {
      setResolved(riskCache.get(assetId) || null);
      return;
    }

    let cancelled = false;
    apiClient
      .get<Array<{ bwvs_score?: number }>>(`/assets/${encodeURIComponent(assetId)}/risks`)
      .then((risks) => {
        if (cancelled) return;
        const maxBwvs = Array.isArray(risks) && risks.length > 0
          ? Math.max(...risks.map((r) => Number(r.bwvs_score || 0)))
          : null;
        const next: RiskData =
          maxBwvs !== null && !Number.isNaN(maxBwvs)
            ? { bwvs_score: Math.round(maxBwvs), risk_level: scoreToLevel(maxBwvs) }
            : { bwvs_score: null, risk_level: "UNASSESSED" };
        riskCache.set(assetId, next);
        setResolved(next);
      })
      .catch(() => {
        if (!cancelled) {
          setResolved({ bwvs_score: null, risk_level: "UNASSESSED" });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [assetId, score, level]);

  if (!assetId && typeof score !== "number") return null;

  const badgeLevel = resolved?.risk_level || "UNASSESSED";
  const badgeScore = resolved?.bwvs_score;
  const color = getRiskColor(badgeLevel);

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        background: `${color}15`,
        border: `1px solid ${color}40`,
        borderRadius: 4,
        padding: "1px 6px",
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 9,
        fontWeight: 700,
        color,
        letterSpacing: 0.5,
        whiteSpace: "nowrap",
      }}
    >
      <span>{badgeLevel}</span>
      <span style={{ opacity: 0.4, borderLeft: `1px solid ${color}`, height: 8, margin: "0 2px" }} />
      <span>{badgeScore !== null && badgeScore !== undefined ? badgeScore : "N/A"}</span>
    </span>
  );
}

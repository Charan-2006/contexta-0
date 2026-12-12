"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  apiClient,
  authApi,
  incidentsApi,
  ledgerApi,
  logsApi,
  mlApi,
  reportsApi,
  risksApi,
  twinApi,
  type MlHealth,
  type MlModelTelemetry,
  type ReportSummary,
} from "@/lib/api";
import { runAgentDiscussionQuery } from "./discussionApi";
import {
  AGENTS,
  C,
  SEV_COLORS,
  type AgentHealthItem,
  type AgentLogEntry,
  type AiAgentHealthSummary,
  type AuditBlockSummary,
  type CveItem,
  type CveStats,
  type DiscussionMessage,
  type ThreatRow,
  type TwinGraphState,
} from "./types";

export function useSocTelemetry() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (typeof window !== "undefined" && !apiClient.isAuthenticated()) {
      window.location.href = "/login";
    }
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      apiClient.clearTokens();
    }
    window.location.href = "/login";
  }, []);

  const [threats, setThreats] = useState<ThreatRow[]>([]);
  const [cves, setCves] = useState<CveItem[]>([]);
  const [cveStats, setCveStats] = useState<CveStats>({
    total: 0,
    critical: 0,
    high: 0,
    exploited: 0,
    kev: 0,
  });
  const [blocks, setBlocks] = useState<AuditBlockSummary[]>([]);
  const [bwvsScore, setBwvsScore] = useState<number>(7.4);
  const [agentLogs, setAgentLogs] = useState<AgentLogEntry[]>([]);
  const [reportSummary, setReportSummary] = useState<ReportSummary | null>(null);
  const [twinGraph, setTwinGraph] = useState<TwinGraphState>({
    nodes: [],
    edges: [],
    stats: null,
    source: null,
  });
  const [selected, setSelected] = useState<ThreatRow | null>(null);
  const [running, setRunning] = useState(true);

  const [discussionOpen, setDiscussionOpen] = useState(false);
  const [discussionRisk, setDiscussionRisk] = useState("");
  const [discussionMessages, setDiscussionMessages] = useState<DiscussionMessage[]>([]);
  const [discussionLoading, setDiscussionLoading] = useState(false);

  const [mlHealth, setMlHealth] = useState<MlHealth | null>(null);
  const [mlHealthError, setMlHealthError] = useState<string | null>(null);

  const syncBackendData = useCallback(async () => {
    try {
      const [incidentsRes, blocksRes, risksRes, logsRes, summaryRes, twinRes] =
        await Promise.allSettled([
          incidentsApi.list({ page_size: 25 }),
          ledgerApi.getBlocks(),
          risksApi.getTop10(),
          logsApi.list({ limit: 25 }),
          reportsApi.summary(),
          twinApi.exportTopology(),
        ]);

      if (incidentsRes.status === "fulfilled" && incidentsRes.value) {
        const mappedThreats: ThreatRow[] = incidentsRes.value.map((inc) => ({
          id: inc.id,
          type: (inc.incident_type || "Security Alert").replace(/_/g, " ").toUpperCase(),
          severity: (inc.severity || "HIGH").toUpperCase(),
          src:
            inc.affected_assets && inc.affected_assets.length > 0
              ? inc.affected_assets[0]
              : "Core Segment",
          dst: "Corporate DMZ",
          port: 443,
          bwvs: inc.severity === "critical" ? 8.9 : inc.severity === "high" ? 6.8 : 4.5,
          ts: inc.created_at || new Date().toISOString(),
          status: (inc.status || "INVESTIGATING").toUpperCase(),
          agent: "Sentinel AI",
          cve: null,
          title: inc.title,
        }));
        setThreats(mappedThreats);
      }

      if (blocksRes.status === "fulfilled" && blocksRes.value) {
        const rawList = Array.isArray(blocksRes.value) ? blocksRes.value : [];
        const mappedBlocks: AuditBlockSummary[] = rawList.map((raw) => {
          const b = raw as unknown as Record<string, unknown>;
          const tsVal = b.timestamp ?? b.created_at;
          const formattedTs =
            typeof tsVal === "number"
              ? new Date(tsVal * 1000).toISOString()
              : typeof tsVal === "string"
                ? tsVal
                : new Date().toISOString();
          return {
            hash: String(b.block_hash || b.hash || "00000000").slice(0, 16),
            prev: String(b.previous_hash || b.prev || "00000000").slice(0, 16),
            op: String(b.action_type || b.event_type || b.op || "LOG"),
            actor: String(b.actor || "system"),
            ts: formattedTs,
            verified: true,
          };
        });
        setBlocks(mappedBlocks);
      }

      if (risksRes.status === "fulfilled" && risksRes.value?.risks?.length > 0) {
        const topScore = risksRes.value.risks[0]?.bwvs_score || 7.4;
        setBwvsScore(+(topScore > 10 ? topScore / 10 : topScore).toFixed(1));
      }

      if (logsRes.status === "fulfilled" && Array.isArray(logsRes.value?.items)) {
        const mappedLogs: AgentLogEntry[] = logsRes.value.items.map((l) => {
          const sevKey = String(l.severity || "INFO").toUpperCase();
          return {
            id: l.id,
            ts: l.created_at ? new Date(l.created_at).toLocaleTimeString() : "—",
            agent: `${String(l.source || "SIEM").toUpperCase()} · ${sevKey}`,
            msg: l.message,
            color: SEV_COLORS[sevKey] || C.cyan,
            at: l.created_at ? new Date(l.created_at).getTime() : Date.now(),
          };
        });
        setAgentLogs(mappedLogs);
      }

      if (summaryRes.status === "fulfilled" && summaryRes.value) {
        setReportSummary(summaryRes.value);
      }

      if (twinRes.status === "fulfilled" && twinRes.value) {
        setTwinGraph({
          nodes: Array.isArray(twinRes.value.nodes) ? twinRes.value.nodes : [],
          edges: Array.isArray(twinRes.value.edges) ? twinRes.value.edges : [],
          stats: twinRes.value.stats || null,
          source: twinRes.value.source || null,
        });
      }
    } catch (err) {
      console.warn("Backend sync error:", err);
    }
  }, []);

  useEffect(() => {
    syncBackendData();
    if (!running) return;
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      syncBackendData();
    }, 8000);
    return () => clearInterval(interval);
  }, [running, syncBackendData]);

  useEffect(() => {
    async function fetchCVEs() {
      try {
        const [recentRes, statsRes] = await Promise.allSettled([
          apiClient.get<{ cves?: Array<Record<string, unknown>> }>("/cves/public/recent?limit=50"),
          apiClient.get<CveStats>("/cves/public/stats"),
        ]);
        if (recentRes.status === "fulfilled" && recentRes.value) {
          const data = recentRes.value;
          setCves(
            (data.cves || []).map((c) => {
              const sw = Array.isArray(c.affected_software) ? c.affected_software : [];
              const firstSw = typeof sw[0] === "string" ? sw[0].replace(":", " ") : "Unknown";
              const pub = typeof c.published_date === "string" ? c.published_date : null;
              return {
                id: String(c.cve_id || ""),
                product: firstSw,
                cvss: Number(c.cvss_score || 0),
                severity: String(c.severity || "MEDIUM").toUpperCase(),
                kev: Boolean(c.cisa_kev),
                desc: String(c.description || ""),
                published: pub ? new Date(pub).toLocaleDateString() : "N/A",
              };
            })
          );
        }
        if (statsRes.status === "fulfilled" && statsRes.value) {
          setCveStats(statsRes.value);
        }
      } catch (e) {
        console.warn("CVE fetch failed", e);
      }
    }
    fetchCVEs();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const pollMlHealth = async () => {
      try {
        const data = await mlApi.health();
        if (cancelled) return;
        setMlHealth(data);
        setMlHealthError(null);
      } catch (e: unknown) {
        if (!cancelled) {
          setMlHealthError(e instanceof Error ? e.message : "ML health endpoint unreachable");
        }
      }
    };
    pollMlHealth();
    const timer = setInterval(pollMlHealth, 30000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const aiAgentHealth = useMemo<AiAgentHealthSummary>(() => {
    const now = Date.now();
    const perAgent: AgentHealthItem[] = AGENTS.map((agent) => {
      const logs = agentLogs.filter((l) => l.agent === agent.name);
      const latest = logs[0];
      const statusBase = agent.status === "ACTIVE" ? 82 : 66;
      const activityBoost = Math.min(logs.length * 2, 12);
      const freshnessBoost = latest?.at
        ? now - latest.at <= 10000
          ? 8
          : now - latest.at <= 30000
            ? 4
            : 0
        : 0;
      const score = Math.min(99, Math.max(45, Math.round(statusBase + activityBoost + freshnessBoost)));
      const health: AgentHealthItem["health"] =
        score >= 90 ? "OPTIMAL" : score >= 75 ? "HEALTHY" : "DEGRADED";
      return {
        id: agent.id,
        name: agent.name,
        color: agent.color,
        status: agent.status,
        score,
        health,
        lastMsg: latest?.msg || "Monitoring...",
      };
    });

    const overallScore = Math.round(
      perAgent.reduce((acc, a) => acc + a.score, 0) / Math.max(perAgent.length, 1)
    );
    const activeCount = AGENTS.filter((a) => a.status === "ACTIVE").length;
    const recentLogCount = agentLogs.filter((l) => l.at && now - l.at <= 60000).length;
    const avgRecencySec = Math.round(
      perAgent.reduce((acc, a) => {
        const log = agentLogs.find((l) => l.agent === a.name && l.at);
        return acc + (log ? Math.min(60, (now - log.at) / 1000) : 60);
      }, 0) / Math.max(perAgent.length, 1)
    );

    return {
      overallScore,
      activeCount,
      totalAgents: AGENTS.length,
      throughputPerMin: recentLogCount,
      avgRecencySec,
      perAgent,
    };
  }, [agentLogs]);

  const handleAgentDiscussion = useCallback(async (riskName: string, incidentId?: string) => {
    setDiscussionRisk(riskName);
    setDiscussionOpen(true);
    setDiscussionLoading(true);
    setDiscussionMessages([]);
    try {
      setDiscussionMessages(await runAgentDiscussionQuery(riskName, incidentId));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Analysis service unavailable.";
      setDiscussionMessages([
        { agent: "analyst", message: `[ERROR] ${msg}`, timestamp: new Date().toLocaleTimeString() },
      ]);
    } finally {
      setDiscussionLoading(false);
    }
  }, []);

  const mlModelsByKey: Record<string, MlModelTelemetry> = Object.fromEntries(
    (mlHealth?.models || []).map((m) => [m.key, m])
  );
  const mlStatusColor = mlHealth?.status === "HEALTHY" ? C.green : mlHealth ? C.yellow : mlHealthError ? C.red : C.muted;

  return {
    mounted, threats, cves, cveStats, blocks, bwvsScore, agentLogs, reportSummary, twinGraph,
    selected, setSelected, running, setRunning,
    discussionOpen, setDiscussionOpen, discussionRisk, discussionMessages, discussionLoading,
    mlHealth, mlHealthError, mlModelsByKey, mlStatusColor,
    aiAgentHealth, syncBackendData, handleAgentDiscussion, handleLogout,
  };
}

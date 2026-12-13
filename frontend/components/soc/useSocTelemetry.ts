"use client";

import { useCallback, useEffect, useState } from "react";
import {
  agentsApi,
  apiClient,
  authApi,
  incidentsApi,
  ledgerApi,
  logsApi,
  mlApi,
  reportsApi,
  risksApi,
  twinApi,
  type AgentStatusResponse,
  type MlHealth,
  type MlModelTelemetry,
  type ReportSummary,
  type User,
} from "@/lib/api";
import { errorText } from "@/lib/errors";
import { parseApiDate } from "@/lib/time";
import { runAgentDiscussionQuery } from "./discussionApi";
import {
  C,
  SEV_COLORS,
  classifyIncident,
  type AgentLogEntry,
  type AuditBlockSummary,
  type CveItem,
  type CveStats,
  type DiscussionMessage,
  type FeedStatus,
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
  const [cvesLoading, setCvesLoading] = useState(true);
  const [cvesError, setCvesError] = useState<string | null>(null);
  const [cveStats, setCveStats] = useState<CveStats>({
    total: 0,
    critical: 0,
    high: 0,
    exploited: 0,
    kev: 0,
  });
  const [blocks, setBlocks] = useState<AuditBlockSummary[]>([]);
  const [blockTotal, setBlockTotal] = useState<number | null>(null);
  // Highest calculated BWVS on a 0-10 scale; null until (or unless) a risk has been scored.
  const [bwvsScore, setBwvsScore] = useState<number | null>(null);
  const [agentStatus, setAgentStatus] = useState<AgentStatusResponse | null>(null);
  const [agentStatusError, setAgentStatusError] = useState<string | null>(null);
  const [feed, setFeed] = useState<FeedStatus>({ loaded: false, failed: [], error: null });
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
  const [currentUser, setCurrentUser] = useState<User | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || !apiClient.isAuthenticated()) return;
    let active = true;
    authApi
      .getMe()
      .then((user) => {
        if (active) setCurrentUser(user);
      })
      .catch(() => {
        if (active) setCurrentUser(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const syncBackendData = useCallback(async () => {
    if (!apiClient.isAuthenticated()) return;
    const [incidentsRes, blocksRes, risksRes, logsRes, summaryRes, twinRes, agentsRes] =
      await Promise.allSettled([
        incidentsApi.list({ page_size: 25 }),
        ledgerApi.getLatestBlocks(50),
        risksApi.getTop10(),
        logsApi.list({ limit: 25 }),
        reportsApi.summary(),
        twinApi.exportTopology(),
        agentsApi.getStatus(),
      ]);

    // The refresh token was rejected while polling: the session is over.
    if (!apiClient.isAuthenticated()) {
      window.location.href = "/login";
      return;
    }

    const results: Array<[string, PromiseSettledResult<unknown>]> = [
      ["incidents", incidentsRes],
      ["ledger", blocksRes],
      ["risks", risksRes],
      ["logs", logsRes],
      ["reports", summaryRes],
      ["digital twin", twinRes],
      ["agents", agentsRes],
    ];
    const rejected = results.filter(([, r]) => r.status === "rejected");
    const firstError = rejected[0]?.[1] as PromiseRejectedResult | undefined;
    setFeed({
      loaded: true,
      failed: rejected.map(([name]) => name),
      error: firstError ? errorText(firstError.reason, "Live data could not be refreshed") : null,
    });

    const assetNames = new Map<string, string>(
      twinRes.status === "fulfilled" ? (twinRes.value?.nodes || []).map((n) => [n.id, n.name || n.id]) : []
    );

    if (incidentsRes.status === "fulfilled") {
      setThreats(
        (incidentsRes.value || []).map((inc) => {
          const assetIds = (inc.affected_assets || []).map(String);
          const first = assetIds[0];
          return {
            id: inc.id,
            title: inc.title,
            type: classifyIncident(inc.title, inc.description),
            severity: (inc.severity || "unknown").toUpperCase(),
            src: first
              ? `${assetNames.get(first) || first}${assetIds.length > 1 ? ` +${assetIds.length - 1}` : ""}`
              : inc.linked_risk?.asset_name || "No asset linked",
            assetIds,
            ts: inc.created_at,
            status: (inc.status || "unknown").toUpperCase(),
            risk: inc.linked_risk || null,
          };
        })
      );
    }

    if (blocksRes.status === "fulfilled") {
      setBlocks(
        (blocksRes.value?.blocks || []).map((b) => ({
          index: b.index,
          hash: b.hash,
          prev: b.previous_hash,
          op: b.event_type,
          actor: b.actor,
          ts: parseApiDate(b.timestamp)?.toISOString() || "",
        }))
      );
      setBlockTotal(blocksRes.value?.total ?? null);
    }

    if (risksRes.status === "fulfilled") {
      const top = risksRes.value?.risks?.[0]?.bwvs_score;
      setBwvsScore(typeof top === "number" ? +(top / 10).toFixed(1) : null);
    }

    if (agentsRes.status === "fulfilled") {
      setAgentStatus(agentsRes.value);
      setAgentStatusError(null);
    } else {
      setAgentStatusError(errorText(agentsRes.reason, "Agent telemetry unavailable"));
    }

    if (logsRes.status === "fulfilled" && Array.isArray(logsRes.value?.items)) {
      setAgentLogs(
        logsRes.value.items.map((l) => {
          const sevKey = String(l.severity || "INFO").toUpperCase();
          return {
            id: l.id,
            ts: parseApiDate(l.created_at)?.toLocaleTimeString() || "—",
            agent: `${String(l.source || "SIEM").toUpperCase()} · ${sevKey}`,
            msg: l.message,
            color: SEV_COLORS[sevKey] || C.cyan,
          };
        })
      );
    }

    if (summaryRes.status === "fulfilled" && summaryRes.value) setReportSummary(summaryRes.value);

    if (twinRes.status === "fulfilled" && twinRes.value) {
      setTwinGraph({
        nodes: Array.isArray(twinRes.value.nodes) ? twinRes.value.nodes : [],
        edges: Array.isArray(twinRes.value.edges) ? twinRes.value.edges : [],
        stats: twinRes.value.stats || null,
        source: twinRes.value.source || null,
      });
    }
  }, []);

  useEffect(() => {
    syncBackendData();
    if (!running) return;
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      syncBackendData();
    }, 30000);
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
        if (recentRes.status === "rejected") setCvesError(errorText(recentRes.reason, "CVE feed unavailable"));
      } finally {
        setCvesLoading(false);
      }
    }
    fetchCVEs();
  }, []);

  const refreshMlHealth = useCallback(async () => {
    try {
      setMlHealth(await mlApi.health());
      setMlHealthError(null);
    } catch (e: unknown) {
      setMlHealthError(errorText(e, "ML health endpoint unreachable"));
    }
  }, []);

  useEffect(() => {
    refreshMlHealth();
    const timer = setInterval(refreshMlHealth, 30000);
    return () => clearInterval(timer);
  }, [refreshMlHealth]);

  const handleAgentDiscussion = useCallback(async (riskName: string, incidentId?: string) => {
    setDiscussionRisk(riskName);
    setDiscussionOpen(true);
    setDiscussionLoading(true);
    setDiscussionMessages([]);
    try {
      setDiscussionMessages(await runAgentDiscussionQuery(riskName, incidentId));
      syncBackendData(); // a run on a real incident adds agent telemetry and a ledger block
    } catch (e: unknown) {
      setDiscussionMessages([
        { agent: "analyst", message: `[ERROR] ${errorText(e, "Analysis service unavailable")}`, timestamp: new Date().toLocaleTimeString() },
      ]);
    } finally {
      setDiscussionLoading(false);
    }
  }, [syncBackendData]);

  const mlModelsByKey: Record<string, MlModelTelemetry> = Object.fromEntries(
    (mlHealth?.models || []).map((m) => [m.key, m])
  );
  const mlStatusColor = mlHealthError ? C.red : mlHealth?.status === "HEALTHY" ? C.green : mlHealth ? C.yellow : C.muted;

  return {
    mounted, threats, cves, cvesLoading, cvesError, cveStats, blocks, blockTotal, bwvsScore, agentLogs, reportSummary, twinGraph,
    selected, setSelected, running, setRunning,
    discussionOpen, setDiscussionOpen, discussionRisk, discussionMessages, discussionLoading,
    mlHealth, mlHealthError, mlModelsByKey, mlStatusColor, currentUser,
    agentStatus, agentStatusError, feed, refreshMlHealth, syncBackendData, handleAgentDiscussion, handleLogout,
  };
}

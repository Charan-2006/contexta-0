"use client";

import { useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CheckSquare,
  Server,
  Settings as SettingsIcon,
  Shield,
  ShieldAlert,
} from "lucide-react";
import ActionsView from "@/components/ActionsView";
import AlertsView from "@/components/AlertsView";
import AssetsView from "@/components/AssetsView";
import ExecutiveView from "@/components/ExecutiveView";
import ReportsView from "@/components/ReportsView";
import RisksView from "@/components/RisksView";
import SettingsView from "@/components/SettingsView";
import SocAgentsHealthTab from "./soc/SocAgentsHealthTab";
import SocBlockchainTab from "./soc/SocBlockchainTab";
import SocBwvsTab from "./soc/SocBwvsTab";
import SocCveTab from "./soc/SocCveTab";
import SocDigitalTwinTab from "./soc/SocDigitalTwinTab";
import SocDiscussionModal from "./soc/SocDiscussionModal";
import SocOverviewTab from "./soc/SocOverviewTab";
import SocPlaybooksTab from "./soc/SocPlaybooksTab";
import SocSentinelTab from "./soc/SocSentinelTab";
import SocShell from "./soc/SocShell";
import { C, isOpenThreat, type NavItem, type NavTabId } from "./soc/types";
import { useSocTelemetry } from "./soc/useSocTelemetry";

const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", icon: "⬡", label: "SOC Overview" },
  { id: "risks", icon: <ShieldAlert size={14} />, label: "Top Risks" },
  { id: "alerts", icon: <AlertTriangle size={14} />, label: "Alerts Feed" },
  { id: "actions", icon: <CheckSquare size={14} />, label: "Response Actions" },
  { id: "assets", icon: <Server size={14} />, label: "Asset Inventory" },
  { id: "sentinel", icon: "◈", label: "Sentinel AI" },
  { id: "bwvs", icon: "◎", label: "BWVS Scoring" },
  { id: "digital", icon: "⬢", label: "Digital Twin" },
  { id: "cve", icon: "◉", label: "CVE Intelligence" },
  { id: "playbooks", icon: "▶", label: "Response Playbooks" },
  { id: "agents", icon: "◈", label: "Agents & Model Health" },
  { id: "blockchain", icon: "⬡", label: "Audit Ledger" },
  { id: "reports", icon: <BarChart3 size={14} />, label: "Reports" },
  { id: "executive", icon: <Shield size={14} />, label: "Executive View" },
  { id: "settings", icon: <SettingsIcon size={14} />, label: "Settings" },
];

export default function ContexaSOC() {
  const [page, setPage] = useState<NavTabId>("dashboard");
  const {
    mounted,
    threats,
    cves,
    cvesLoading,
    cvesError,
    cveStats,
    blocks,
    blockTotal,
    bwvsScore,
    agentLogs,
    reportSummary,
    twinGraph,
    selected,
    setSelected,
    running,
    setRunning,
    discussionOpen,
    setDiscussionOpen,
    discussionRisk,
    discussionMessages,
    discussionLoading,
    mlHealth,
    mlHealthError,
    mlModelsByKey,
    mlStatusColor,
    currentUser,
    agentStatus,
    agentStatusError,
    feed,
    refreshMlHealth,
    syncBackendData,
    handleAgentDiscussion,
    handleLogout,
  } = useSocTelemetry();

  const openThreats = threats.filter(isOpenThreat);
  const activeThreats = openThreats.length;
  const critCount = openThreats.filter((t) => t.severity === "CRITICAL").length;

  if (!mounted) return <div style={{ minHeight: "100vh", background: C.bg }} />;

  return (
    <>
      <SocShell
        navItems={NAV_ITEMS}
        page={page}
        onSelectPage={setPage}
        activeThreats={activeThreats}
        critCount={critCount}
        bwvsScore={bwvsScore}
        feed={feed}
        mlHealthError={mlHealthError}
        onRetryFeed={syncBackendData}
        running={running}
        onToggleRunning={() => setRunning((r) => !r)}
        mlHealth={mlHealth}
        mlStatusColor={mlStatusColor}
        currentUser={currentUser}
        onLogout={handleLogout}
      >
        {page === "risks" && <RisksView />}
        {page === "alerts" && <AlertsView />}
        {page === "actions" && <ActionsView />}
        {page === "assets" && <AssetsView />}
        {page === "reports" && <ReportsView />}
        {page === "executive" && <ExecutiveView />}
        {page === "settings" && <SettingsView />}

        {page === "dashboard" && (
          <SocOverviewTab
            threats={threats}
            selected={selected}
            onSelect={setSelected}
            onDiscuss={handleAgentDiscussion}
            agentLogs={agentLogs}
            onRefresh={syncBackendData}
            reportSummary={reportSummary}
            cves={cves}
            cveStats={cveStats}
            blocks={blocks}
            bwvsScore={bwvsScore}
            activeThreats={activeThreats}
            critCount={critCount}
            loaded={feed.loaded}
            cvesLoading={cvesLoading}
          />
        )}

        {page === "sentinel" && (
          <SocSentinelTab
            threats={threats}
            selected={selected}
            onSelect={setSelected}
            onDiscuss={handleAgentDiscussion}
            mlHealth={mlHealth}
            mlHealthError={mlHealthError}
            mlStatusColor={mlStatusColor}
            mlModelsByKey={mlModelsByKey}
            loaded={feed.loaded}
          />
        )}

        {page === "bwvs" && <SocBwvsTab bwvsScore={bwvsScore} threats={threats} loaded={feed.loaded} />}
        {page === "digital" && <SocDigitalTwinTab twinGraph={twinGraph} threats={threats} />}
        {page === "cve" && <SocCveTab cves={cves} cveStats={cveStats} loading={cvesLoading} error={cvesError} />}
        {page === "blockchain" && <SocBlockchainTab blocks={blocks} blockTotal={blockTotal} loaded={feed.loaded} />}
        {page === "playbooks" && <SocPlaybooksTab />}
        {page === "agents" && (
          <SocAgentsHealthTab
            agentStatus={agentStatus}
            agentStatusError={agentStatusError}
            onRefresh={syncBackendData}
            onRefreshMl={refreshMlHealth}
            mlHealth={mlHealth}
            mlHealthError={mlHealthError}
            mlStatusColor={mlStatusColor}
          />
        )}
      </SocShell>

      <SocDiscussionModal
        isOpen={discussionOpen}
        onClose={() => setDiscussionOpen(false)}
        riskName={discussionRisk}
        messages={discussionMessages}
        isLoading={discussionLoading}
      />
    </>
  );
}

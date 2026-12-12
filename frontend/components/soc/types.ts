import type { ReactNode } from "react";

export const C = {
  bg: "#060B1A",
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
  blue: "#60A5FA",
  purple: "#A78BFA",
  teal: "#34D399",
  green: "#22C55E",
  warning: "#F59E0B",
  red: "#EF4444",
  yellow: "#A78BFA",
  orange: "#F59E0B",
} as const;

export const ATTACK_TYPES = [
  "DDoS",
  "BruteForce",
  "SQLi",
  "PortScan",
  "Bot",
  "Infiltration",
  "Ransomware",
  "Phishing",
] as const;

export const SEV_COLORS: Record<string, string> = {
  CRITICAL: C.red,
  HIGH: C.warning,
  MEDIUM: C.blue,
  LOW: C.green,
};

export interface AgentMetadata {
  id: string;
  name: string;
  role: string;
  color: string;
  status: "ACTIVE" | "STANDBY" | string;
}

export const AGENTS: AgentMetadata[] = [
  { id: "recon", name: "Recon Analyst", role: "Threat Reconnaissance", color: C.cyan, status: "ACTIVE" },
  { id: "vuln", name: "Vuln Assessor", role: "CVE Correlation", color: C.purple, status: "ACTIVE" },
  { id: "forensic", name: "Forensic Investigator", role: "Evidence Collection", color: C.blue, status: "ACTIVE" },
  { id: "response", name: "Response Orchestrator", role: "Playbook Execution", color: C.teal, status: "ACTIVE" },
  { id: "intel", name: "OSINT Collector", role: "Threat Intelligence Feed", color: C.indigo, status: "STANDBY" },
  { id: "risk", name: "Business Risk Scorer", role: "BWVS Calculation", color: C.blue, status: "ACTIVE" },
];

export type NavTabId =
  | "dashboard"
  | "risks"
  | "alerts"
  | "actions"
  | "assets"
  | "sentinel"
  | "bwvs"
  | "digital"
  | "cve"
  | "playbooks"
  | "agents"
  | "blockchain"
  | "reports"
  | "executive"
  | "settings";

export interface NavItem {
  id: NavTabId;
  icon: ReactNode;
  label: string;
}

export interface ThreatRow {
  id: string;
  type: string;
  severity: string;
  src: string;
  dst: string;
  port: number;
  bwvs: number;
  ts: string;
  status: string;
  agent: string;
  cve: string | null;
  title?: string;
}

export interface AuditBlockSummary {
  hash: string;
  prev: string;
  op: string;
  operation?: string;
  previous_hash?: string;
  actor: string;
  ts: string;
  verified: boolean;
}

export interface AgentLogEntry {
  id?: string;
  ts: string;
  agent: string;
  msg: string;
  color: string;
  at: number;
}

export interface DiscussionMessage {
  agent: string;
  message: string;
  timestamp: string;
}

export interface TopologyNode {
  id: string;
  name?: string;
  type?: string;
  criticality?: string;
  zone?: string;
  [key: string]: unknown;
}

export interface TopologyEdge {
  source: string;
  target: string;
  type?: string;
  [key: string]: unknown;
}

export interface TwinGraphState {
  nodes: TopologyNode[];
  edges: TopologyEdge[];
  stats: Record<string, unknown> | null;
  source: string | null;
}

export interface CveItem {
  id: string;
  product: string;
  cvss: number;
  severity: string;
  kev: boolean;
  desc: string;
  published: string;
}

export interface CveStats {
  total: number;
  critical: number;
  high: number;
  exploited: number;
  kev: number;
}

export interface AgentHealthItem {
  id: string;
  name: string;
  color: string;
  status: string;
  score: number;
  health: "OPTIMAL" | "HEALTHY" | "DEGRADED";
  lastMsg: string;
}

export interface AiAgentHealthSummary {
  overallScore: number;
  activeCount: number;
  totalAgents: number;
  throughputPerMin: number;
  avgRecencySec: number;
  perAgent: AgentHealthItem[];
}

export const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

export const formatMetricDuration = (seconds: number | null | undefined): string => {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) {
    return "N/A";
  }
  if (seconds < 60) return `${Number(seconds).toFixed(1)}s`;
  if (seconds < 3600) return `${(Number(seconds) / 60).toFixed(1)}m`;
  return `${(Number(seconds) / 3600).toFixed(1)}h`;
};

import type { ReactNode } from "react";
import type { LinkedRisk } from "@/lib/api";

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

/** Display metadata for the five orchestrator agents (keys match the backend). */
export const AGENT_META: Record<string, { label: string; role: string; color: string }> = {
  analyst: { label: "Security Analyst", role: "Triage and classification", color: C.cyan },
  intel: { label: "Threat Intelligence", role: "Attribution and IOC correlation", color: C.purple },
  forensics: { label: "Digital Forensics", role: "Evidence and timeline", color: C.blue },
  business: { label: "Business Impact", role: "Financial and compliance impact", color: C.warning },
  response: { label: "Response Coordinator", role: "Containment planning", color: C.teal },
  consensus: { label: "Consensus", role: "Cross-agent agreement", color: C.green },
};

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
  title: string;
  /** Attack category derived from the incident's own text; "Other" if nothing matches. */
  type: string;
  severity: string;
  /** Affected asset name, or a plain statement that none is linked. */
  src: string;
  assetIds: string[];
  ts: string;
  status: string;
  /** Calculated risk this incident was raised from; null when it is not linked to one. */
  risk: LinkedRisk | null;
}

const CLOSED_STATUSES = new Set(["RESOLVED", "CLOSED"]);
export const isOpenThreat = (t: ThreatRow): boolean => !CLOSED_STATUSES.has(t.status);

const ATTACK_PATTERNS: ReadonlyArray<readonly [(typeof ATTACK_TYPES)[number], RegExp]> = [
  ["DDoS", /ddos|denial.?of.?service|\bflood/i],
  ["BruteForce", /brute.?force|credential.?stuff|password.?spray|failed login/i],
  ["SQLi", /sql.?inject|sqli\b|union.?select/i],
  ["Ransomware", /ransom|lockbit|blackcat/i],
  ["Phishing", /phish|social.?engineer/i],
  ["PortScan", /port.?scan|syn.?scan|reconnaissance|\bnmap\b/i],
  ["Bot", /\bbot(net)?\b|\bc2\b|beacon|command.?and.?control/i],
  ["Infiltration", /infiltrat|lateral.?movement|exfiltrat|privilege.?escalat/i],
];

export function classifyIncident(...texts: Array<string | null | undefined>): string {
  const text = texts.filter(Boolean).join(" ");
  return ATTACK_PATTERNS.find(([, pattern]) => pattern.test(text))?.[0] ?? "Other";
}

export interface AuditBlockSummary {
  index: number;
  hash: string;
  prev: string;
  op: string;
  actor: string;
  ts: string;
}

/** Whether the dashboard's own polling currently reaches the backend. */
export interface FeedStatus {
  loaded: boolean;
  failed: string[];
  error: string | null;
}

export interface AgentLogEntry {
  id?: string;
  ts: string;
  agent: string;
  msg: string;
  color: string;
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

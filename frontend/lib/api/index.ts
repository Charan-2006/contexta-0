/**
 * CONTEXTA - API Services & Domain Types
 * Fully typed API layer derived from backend Pydantic models.
 */

import { apiClient, ApiClient, ApiError } from "./client";

export { apiClient, ApiClient, ApiError };

// ─── DOMAIN TYPES ─────────────────────────────────────────────────────────

export type UserRole = "admin" | "analyst" | "viewer" | "executive";

export interface User {
  id: string;
  email: string;
  username: string;
  full_name?: string | null;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  last_login?: string | null;
}

export interface Token {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
}

export type AssetType =
  | "server"
  | "workstation"
  | "network_device"
  | "firewall"
  | "database"
  | "web_server"
  | "cloud_resource"
  | "iot_device";

export type ExposureLevel =
  | "internet_facing"
  | "dmz"
  | "internal_broad"
  | "internal_segmented"
  | "isolated";

export type AssetCriticality =
  | "payment_payroll"
  | "core_backend"
  | "crm_hr"
  | "dev_test";

export interface Asset {
  id: string;
  name: string;
  hostname?: string | null;
  ip_address?: string | null;
  asset_type: AssetType | string;
  os?: string | null;
  software: string[];
  exposure_level: ExposureLevel | string;
  criticality: AssetCriticality | string;
  business_unit?: string | null;
  owner?: string | null;
  location?: string | null;
  daily_revenue_impact: number;
  is_active: boolean;
  asset_metadata: Record<string, unknown>;
  exposure_score: number;
  criticality_score: number;
  business_impact_score: number;
  created_at: string;
  updated_at: string;

  // UI convenience / alias fields
  vulnerabilities_count?: number;
  department?: string | null;
  operating_system?: string | null;
}

export interface AssetCreate {
  name: string;
  hostname?: string;
  ip_address?: string;
  asset_type: AssetType | string;
  os?: string;
  software?: string[];
  exposure_level?: ExposureLevel | string;
  criticality?: AssetCriticality | string;
  business_unit?: string;
  owner?: string;
  location?: string;
  daily_revenue_impact?: number;
  asset_metadata?: Record<string, unknown>;
}

export interface AssetStats {
  total: number;
  by_type: Record<string, number>;
  by_criticality: Record<string, number>;
  by_exposure: Record<string, number>;
  active_count: number;
}

export type RiskStatus = "open" | "mitigated" | "accepted" | "transferred";

export interface BWVSComponents {
  cvss_score: number;
  exploit_activity: number;
  exposure_level: number;
  asset_criticality: number;
  business_impact: number;
  ai_relevance: number;
  final_bwvs: number;
}

export interface Risk {
  id: string;
  title: string;
  name?: string; // UI alias for title
  description?: string | null;
  cve_id?: string | null;
  cve_ids?: string[]; // UI alias
  asset_id?: string | null;
  bwvs_score: number;
  priority_score: number;
  status: RiskStatus | string;
  severity?: string; // Computed or UI severity
  affected_assets_count?: number; // UI count
  ai_relevance_score: number;
  ai_analysis: Record<string, unknown>;
  freshness_factor: number;
  trend_factor: number;
  first_seen: string;
  last_seen: string;
  related_logs: string[];
  remediation_notes?: string | null;
  is_top_10: boolean;
  bwvs_components?: BWVSComponents | null;
  cve_data?: Record<string, unknown> | null;
  asset_data?: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface TopRisksResponse {
  risks: Risk[];
  last_calculated: string;
  calculation_interval_minutes: number;
}

export interface RiskStats {
  total: number;
  critical_count: number;
  high_count: number;
  medium_count: number;
  low_count: number;
  by_status: Record<string, number>;
  avg_bwvs: number;
}

export interface CVE {
  id: string;
  cve_id: string;
  description: string;
  cvss_score: number;
  cvss_vector?: string | null;
  severity?: string | null;
  affected_software: string[];
  attack_vector?: string | null;
  published_date?: string | null;
  last_modified?: string | null;
  has_exploit: boolean;
  exploit_sources: string[];
  cisa_kev: boolean;
  is_kev?: boolean; // UI alias for cisa_kev
  references: string[];
  ai_extracted_data: Record<string, unknown>;
  is_processed: boolean;
  exploit_activity_score: number;
  created_at: string;
  updated_at: string;
}

export type CVEResponse = CVE;

export interface TrendingCVEsResponse {
  trending_cves: CVE[];
  total: number;
  timeframe_days: number;
}

export interface CVEStats {
  total: number;
  cisa_kev_count: number;
  with_exploits_count: number;
  avg_cvss: number;
  by_severity: Record<string, number>;
}

export type IncidentStatus =
  | "open"
  | "investigating"
  | "contained"
  | "resolved"
  | "closed";

export type IncidentSeverity = "critical" | "high" | "medium" | "low";

export interface TimelineEvent {
  timestamp: string;
  event: string;
  details?: string | null;
}

/** The calculated risk an incident was raised from (null when not linked). */
export interface LinkedRisk {
  id: string;
  title: string;
  bwvs_score: number; // 0-100
  cve_id?: string | null;
  asset_name?: string | null;
  bwvs_components?: BWVSComponents | null;
}

export interface Incident {
  id: string;
  title: string;
  description?: string | null;
  risk_id?: string | null;
  status: IncidentStatus | string;
  severity: IncidentSeverity | string;
  incident_type?: string; // UI alias / categorization
  created_by?: string | null;
  assigned_to?: string | null;
  timeline: TimelineEvent[];
  affected_assets: string[];
  iocs: Record<string, unknown>;
  notes?: string | null;
  resolution?: string | null;
  resolved_at?: string | null;
  linked_risk?: LinkedRisk | null;
  created_at: string;
  updated_at: string;
}

export interface IncidentCreate {
  title: string;
  description?: string;
  risk_id?: string;
  severity?: IncidentSeverity | string;
  assigned_to?: string;
  affected_assets?: string[];
  iocs?: Record<string, unknown>;
}

export interface IncidentUpdate {
  title?: string;
  description?: string;
  status?: IncidentStatus | string;
  severity?: IncidentSeverity | string;
  assigned_to?: string;
  affected_assets?: string[];
  iocs?: Record<string, unknown>;
  notes?: string;
  resolution?: string;
}

export interface PlaybookStep {
  order: number;
  name: string;
  action: string;
  parameters: Record<string, unknown>;
  on_failure?: string;
  timeout_seconds?: number;
}

export interface Playbook {
  id: string;
  name: string;
  description?: string | null;
  category: string;
  steps: PlaybookStep[] | Record<string, unknown>[];
  trigger_conditions: Record<string, unknown>;
  is_active: boolean;
  is_automated: boolean;
  required_permissions: string[];
  estimated_duration: number;
  created_at: string;
  updated_at: string;
}

/** What a paused destructive step will do if approved (backend dry_run_preview). */
export interface PlaybookDryRunPreview {
  action: string;
  target: string;
  step_index: number;
  step_name?: string | null;
  connector?: string | null;
  endpoint?: string | null;
  mode: "live" | "dry_run";
  will_dispatch: boolean;
  rollback_plan: string;
  destructive: boolean;
  target_asset?: { id: string; name?: string; hostname?: string | null; criticality?: string; tier0?: boolean } | null;
  approval_policy: { required_role: "admin" | "analyst"; reason: string };
  incident_id?: string | null;
  created_at?: string;
}

export type PlaybookExecutionStatus =
  | "pending"
  | "running"
  | "pending_approval"
  | "completed"
  | "failed"
  | "cancelled";

export interface PlaybookExecution {
  id: string;
  playbook_id: string;
  playbook_name?: string | null;
  incident_id?: string | null;
  status: PlaybookExecutionStatus | string;
  executed_by?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  step_results: Array<{
    step_index?: number;
    step_order: number;
    step_name: string;
    action?: string | null;
    /** completed (dispatched live) | dry_run | awaiting_approval | approved | rejected | failed */
    status: string;
    output?: Record<string, unknown> | null;
    error?: string | null;
    duration_seconds: number;
  }>;
  output: Record<string, unknown>;
  error_message?: string | null;
  created_at: string;
  // Human-in-the-loop approval
  requires_approval?: boolean;
  approved_by?: string | null;
  approved_at?: string | null;
  rejection_reason?: string | null;
  pending_step_index?: number | null;
  dry_run_preview?: PlaybookDryRunPreview | null;
}

export interface PlaybookExecutionList {
  items: PlaybookExecution[];
  total: number;
  page: number;
  page_size: number;
  status: string | null;
}

export interface AttackPath {
  path: string[];
  risk_score: number;
  description?: string;
  length?: number;
}

export interface SimulationResult {
  simulation_id: string;
  attack_type: string;
  entry_point: string;
  target?: string | null;
  paths_found: AttackPath[];
  blast_radius: string[];
  risk_assessment: string;
  recommendations: string[];
  metrics?: {
    total_paths?: number;
    critical_paths?: number;
    max_depth?: number;
    avg_path_length?: number;
  };
}

export interface TwinStats {
  nodes_count: number;
  edges_count: number;
  total_nodes?: number; // UI alias for nodes_count
  total_edges?: number; // UI alias for edges_count
  density?: number;
  critical_nodes_count?: number;
  average_degree?: number;
  diameter?: number;
  zones?: Record<string, number>;
}

export interface LedgerBlock {
  index: number;
  timestamp: number | string;
  event_type: string;
  data: Record<string, unknown>;
  actor: string;
  previous_hash: string;
  hash: string;
  signature?: string | null;
}

export interface LedgerStats {
  total_blocks: number;
  last_block_timestamp?: string | number | null;
  chain_valid: boolean;
}

export interface LedgerVerification {
  valid: boolean;
  message?: string;
  blocks_verified: number;
  invalid_blocks: number[];
  issues: string[] | null;
  verification_time?: number; // seconds
}

export interface LedgerBlockPage {
  blocks: LedgerBlock[];
  total: number;
}

// ─── API SERVICES ─────────────────────────────────────────────────────────

function helperSeverityFromBwvs(bwvs: number): string {
  if (bwvs >= 80) return "CRITICAL";
  if (bwvs >= 60) return "HIGH";
  if (bwvs >= 40) return "MEDIUM";
  return "LOW";
}

function normalizeRisk(risk: Risk): Risk {
  return {
    ...risk,
    name: risk.name || risk.title,
    severity: risk.severity || helperSeverityFromBwvs(risk.bwvs_score || 0),
    affected_assets_count:
      risk.affected_assets_count !== undefined
        ? risk.affected_assets_count
        : risk.asset_id
        ? 1
        : 0,
    cve_ids: risk.cve_ids || (risk.cve_id ? [String(risk.cve_id)] : []),
  };
}

export const authApi = {
  login: async (email: string, password: string): Promise<Token> => {
    const formData = new URLSearchParams();
    formData.append("username", email);
    formData.append("password", password);

    const tokens = await apiClient.post<Token>("/auth/login", formData, {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    });
    apiClient.setTokens(tokens.access_token, tokens.refresh_token);
    return tokens;
  },

  register: async (data: {
    email: string;
    username: string;
    password: string;
    full_name?: string;
  }): Promise<User> => {
    return apiClient.post<User>("/auth/register", data);
  },

  getMe: async (): Promise<User> => {
    return apiClient.get<User>("/auth/me");
  },

  me: async (): Promise<User> => {
    return apiClient.get<User>("/auth/me");
  },

  logout: async (): Promise<{ message: string }> => {
    // Send the refresh token too so the server revokes both tokens.
    const refreshToken = apiClient.getRefreshToken();
    try {
      return await apiClient.post<{ message: string }>(
        "/auth/logout",
        refreshToken ? { refresh_token: refreshToken } : undefined
      );
    } finally {
      apiClient.clearTokens();
    }
  },

  refresh: async (refreshToken?: string): Promise<Token> => {
    const token = refreshToken || apiClient.getRefreshToken();
    if (!token) throw new Error("No refresh token available");
    // Token goes in the JSON body (not the URL) so it never lands in logs/history.
    const res = await apiClient.post<Token>("/auth/refresh", {
      refresh_token: token,
    });
    apiClient.setTokens(res.access_token, res.refresh_token);
    return res;
  },
};

export const assetsApi = {
  list: async (params?: {
    page?: number;
    page_size?: number;
    asset_type?: string;
    criticality?: string;
  }): Promise<Asset[]> => {
    const query = new URLSearchParams();
    if (params?.page) query.append("page", String(params.page));
    if (params?.page_size) query.append("page_size", String(params.page_size));
    if (params?.asset_type) query.append("asset_type", params.asset_type);
    if (params?.criticality) query.append("criticality", params.criticality);
    const queryString = query.toString();
    const endpoint = `/assets/${queryString ? `?${queryString}` : ""}`;
    const assets = await apiClient.get<Asset[]>(endpoint);
    return assets.map((a) => ({
      ...a,
      vulnerabilities_count: a.vulnerabilities_count ?? 0,
      department: a.department || a.business_unit || null,
      operating_system: a.operating_system || a.os || null,
    }));
  },

  getById: async (id: string): Promise<Asset> => {
    const a = await apiClient.get<Asset>(`/assets/${id}`);
    return {
      ...a,
      vulnerabilities_count: a.vulnerabilities_count ?? 0,
      department: a.department || a.business_unit || null,
      operating_system: a.operating_system || a.os || null,
    };
  },

  getStats: async (): Promise<AssetStats> => {
    const assets = await apiClient.get<Asset[]>("/assets/?page_size=100");
    const stats: AssetStats = {
      total: assets.length,
      by_type: {},
      by_criticality: {},
      by_exposure: {},
      active_count: assets.filter((a) => a.is_active).length,
    };
    assets.forEach((a) => {
      stats.by_type[a.asset_type] = (stats.by_type[a.asset_type] || 0) + 1;
      stats.by_criticality[a.criticality] =
        (stats.by_criticality[a.criticality] || 0) + 1;
      stats.by_exposure[a.exposure_level] =
        (stats.by_exposure[a.exposure_level] || 0) + 1;
    });
    return stats;
  },

  create: async (data: AssetCreate): Promise<Asset> => {
    return apiClient.post<Asset>("/assets/", data);
  },

  update: async (id: string, data: Partial<AssetCreate>): Promise<Asset> => {
    return apiClient.put<Asset>(`/assets/${id}`, data);
  },

  delete: async (id: string): Promise<void> => {
    return apiClient.delete<void>(`/assets/${id}`);
  },

  getVulnerabilities: async (id: string): Promise<CVE[]> => {
    return apiClient.get<CVE[]>(`/assets/${id}/vulnerabilities`);
  },

  getRisks: async (id: string): Promise<Risk[]> => {
    return apiClient.get<Risk[]>(`/assets/${id}/risks`);
  },
};

export const risksApi = {
  getTop10: async (): Promise<TopRisksResponse> => {
    const res = await apiClient.get<TopRisksResponse>("/risks/top10");
    return {
      ...res,
      risks: (res.risks || []).map(normalizeRisk),
    };
  },

  list: async (params?: {
    page?: number;
    page_size?: number;
    status?: string;
    min_bwvs?: number;
  }): Promise<Risk[]> => {
    const query = new URLSearchParams();
    if (params?.page) query.append("page", String(params.page));
    if (params?.page_size) query.append("page_size", String(params.page_size));
    if (params?.status) query.append("status", params.status);
    if (params?.min_bwvs) query.append("min_bwvs", String(params.min_bwvs));
    const queryString = query.toString();
    const endpoint = `/risks/${queryString ? `?${queryString}` : ""}`;
    const risks = await apiClient.get<Risk[]>(endpoint);
    return risks.map(normalizeRisk);
  },

  getById: async (id: string): Promise<Risk> => {
    const r = await apiClient.get<Risk>(`/risks/${id}`);
    return normalizeRisk(r);
  },

  getStats: async (): Promise<RiskStats> => {
    return apiClient.get<RiskStats>("/risks/stats/summary");
  },

  recalculate: async (id: string): Promise<Risk> => {
    return apiClient.post<Risk>(`/risks/${id}/recalculate`);
  },

  updateStatus: async (
    id: string,
    status: RiskStatus | string
  ): Promise<Risk> => {
    return apiClient.put<Risk>(`/risks/${id}/status`, { status });
  },
};

export const cvesApi = {
  list: async (params?: {
    page?: number;
    page_size?: number;
    severity?: string;
    min_cvss?: number;
    has_exploit?: boolean;
  }): Promise<CVE[]> => {
    const query = new URLSearchParams();
    if (params?.page) query.append("page", String(params.page));
    if (params?.page_size) query.append("page_size", String(params.page_size));
    if (params?.severity) query.append("severity", params.severity);
    if (params?.min_cvss) query.append("min_cvss", String(params.min_cvss));
    if (params?.has_exploit !== undefined)
      query.append("has_exploit", String(params.has_exploit));
    const queryString = query.toString();
    const endpoint = `/cves/${queryString ? `?${queryString}` : ""}`;
    const items = await apiClient.get<CVE[]>(endpoint);
    return items.map((c) => ({
      ...c,
      is_kev: c.is_kev ?? c.cisa_kev,
    }));
  },

  getTrending: async (limit: number = 10): Promise<TrendingCVEsResponse> => {
    const res = await apiClient.get<TrendingCVEsResponse | CVE[]>(
      `/cves/trending?limit=${limit}`
    );
    if (Array.isArray(res)) {
      return {
        trending_cves: res.map((c) => ({ ...c, is_kev: c.is_kev ?? c.cisa_kev })),
        total: res.length,
        timeframe_days: 7,
      };
    }
    return {
      ...res,
      trending_cves: (res.trending_cves || []).map((c) => ({
        ...c,
        is_kev: c.is_kev ?? c.cisa_kev,
      })),
    };
  },

  getStats: async (): Promise<CVEStats> => {
    return apiClient.get<CVEStats>("/cves/stats/summary");
  },

  getById: async (id: string): Promise<CVE> => {
    const c = await apiClient.get<CVE>(`/cves/${id}`);
    return { ...c, is_kev: c.is_kev ?? c.cisa_kev };
  },

  searchByProduct: async (
    product: string,
    vendor?: string
  ): Promise<CVE[]> => {
    const query = new URLSearchParams({ product });
    if (vendor) query.append("vendor", vendor);
    const items = await apiClient.get<CVE[]>(
      `/cves/search/by-product?${query.toString()}`
    );
    return items.map((c) => ({ ...c, is_kev: c.is_kev ?? c.cisa_kev }));
  },

  collectKev: async (): Promise<{ message: string; collected: number }> => {
    return apiClient.post<{ message: string; collected: number }>(
      "/cves/collect/kev"
    );
  },

  collectNvd: async (
    daysBack: number = 7
  ): Promise<{ message: string; collected: number }> => {
    return apiClient.post<{ message: string; collected: number }>(
      `/cves/collect/nvd?days_back=${daysBack}`
    );
  },
};

export const incidentsApi = {
  list: async (params?: {
    page?: number;
    page_size?: number;
    status_filter?: string;
    severity_filter?: string;
  }): Promise<Incident[]> => {
    const query = new URLSearchParams();
    if (params?.page) query.append("page", String(params.page));
    if (params?.page_size) query.append("page_size", String(params.page_size));
    if (params?.status_filter)
      query.append("status_filter", params.status_filter);
    if (params?.severity_filter)
      query.append("severity_filter", params.severity_filter);
    const queryString = query.toString();
    const endpoint = `/incidents/${queryString ? `?${queryString}` : ""}`;
    const list = await apiClient.get<Incident[]>(endpoint);
    return list.map((inc) => ({
      ...inc,
      incident_type: inc.incident_type || "Security Incident",
    }));
  },

  getById: async (id: string): Promise<Incident> => {
    const inc = await apiClient.get<Incident>(`/incidents/${id}`);
    return {
      ...inc,
      incident_type: inc.incident_type || "Security Incident",
    };
  },

  create: async (data: IncidentCreate): Promise<Incident> => {
    return apiClient.post<Incident>("/incidents/", data);
  },

  update: async (id: string, data: IncidentUpdate): Promise<Incident> => {
    return apiClient.put<Incident>(`/incidents/${id}`, data);
  },

  close: async (
    id: string,
    data?: {
      resolution_notes?: string;
      resolution?: string;
      lessons_learned?: string;
    }
  ): Promise<Incident> => {
    return apiClient.post<Incident>(`/incidents/${id}/close`, data || {});
  },

  start: async (id: string): Promise<Incident> => {
    return apiClient.post<Incident>(`/incidents/${id}/start`);
  },

  getTimeline: async (id: string): Promise<TimelineEvent[]> => {
    return apiClient.get<TimelineEvent[]>(`/incidents/${id}/timeline`);
  },
};

export const playbooksApi = {
  list: async (params?: { page_size?: number }): Promise<Playbook[]> => {
    const query = params?.page_size ? `?page_size=${params.page_size}` : "";
    return apiClient.get<Playbook[]>(`/playbooks/${query}`);
  },

  getById: async (id: string): Promise<Playbook> => {
    return apiClient.get<Playbook>(`/playbooks/${id}`);
  },

  create: async (data: Partial<Playbook>): Promise<Playbook> => {
    return apiClient.post<Playbook>("/playbooks/", data);
  },

  execute: async (
    id: string,
    data?: { incident_id?: string; parameters?: Record<string, unknown> }
  ): Promise<PlaybookExecution> => {
    return apiClient.post<PlaybookExecution>(`/playbooks/${id}/execute`, {
      playbook_id: id,
      incident_id: data?.incident_id,
      parameters: data?.parameters || {},
    });
  },

  getExecutions: async (id: string): Promise<PlaybookExecution[]> => {
    return apiClient.get<PlaybookExecution[]>(`/playbooks/${id}/executions`);
  },

  /** All executions (newest first); pass "pending_approval" for the approval queue. */
  listExecutions: async (
    status?: PlaybookExecutionStatus | string,
    pageSize = 50
  ): Promise<PlaybookExecutionList> => {
    const query = new URLSearchParams({ page_size: String(pageSize) });
    if (status) query.set("status", status);
    return apiClient.get<PlaybookExecutionList>(`/playbooks/executions?${query.toString()}`);
  },

  /** Approve the paused destructive step and resume. 403 = admin required / four-eyes rule. */
  approveExecution: async (executionId: string): Promise<PlaybookExecution> => {
    return apiClient.post<PlaybookExecution>(
      `/playbooks/executions/${encodeURIComponent(executionId)}/approve`
    );
  },

  /** Reject the paused step (execution is cancelled; nothing is dispatched). */
  rejectExecution: async (executionId: string, reason: string): Promise<PlaybookExecution> => {
    return apiClient.post<PlaybookExecution>(
      `/playbooks/executions/${encodeURIComponent(executionId)}/reject`,
      { reason }
    );
  },
};

export const twinApi = {
  getStats: async (): Promise<TwinStats> => {
    const stats = await apiClient.get<TwinStats>("/twin/stats");
    return {
      ...stats,
      total_nodes: stats.total_nodes ?? stats.nodes_count ?? 0,
      total_edges: stats.total_edges ?? stats.edges_count ?? 0,
    };
  },

  simulate: async (data: {
    attack_type: string;
    entry_point: string;
    target?: string;
  }): Promise<SimulationResult> => {
    const query = new URLSearchParams({
      attack_type: data.attack_type,
      entry_point: data.entry_point,
    });
    if (data.target) query.append("target", data.target);
    return apiClient.post<SimulationResult>(`/twin/simulate?${query.toString()}`);
  },

  simulateAttack: async (compromisedNode: string): Promise<{
    compromised_node: string;
    paths: Array<{ path: string[]; risk_score: number }>;
  }> => {
    return apiClient.post<{
      compromised_node: string;
      paths: Array<{ path: string[]; risk_score: number }>;
    }>("/twin/simulate-attack", { compromised_node: compromisedNode });
  },

  getAttackPaths: async (
    startId: string,
    targetId: string,
    maxDepth: number = 10
  ): Promise<{ paths: string[][] }> => {
    return apiClient.get<{ paths: string[][] }>(
      `/twin/attack-paths/bfs?start_id=${encodeURIComponent(
        startId
      )}&target_id=${encodeURIComponent(targetId)}&max_depth=${maxDepth}`
    );
  },

  getBlastRadius: async (
    assetId: string
  ): Promise<{ asset_id: string; blast_radius: string[]; count: number }> => {
    return apiClient.get<{
      asset_id: string;
      blast_radius: string[];
      count: number;
    }>(`/twin/blast-radius/${assetId}`);
  },

  getGraph: async (): Promise<Record<string, unknown>> => {
    return apiClient.get<Record<string, unknown>>("/twin/export");
  },

  exportTopology: async (): Promise<{
    nodes: Array<{
      id: string;
      name?: string;
      type?: string;
      criticality?: string;
      zone?: string;
      [key: string]: unknown;
    }>;
    edges: Array<{
      source: string;
      target: string;
      type?: string;
      [key: string]: unknown;
    }>;
    vulnerabilities?: Record<string, unknown>;
    stats?: Record<string, unknown>;
    source?: string;
  }> => {
    return apiClient.get("/twin/export");
  },
};

export const AGENT_TYPES = ["analyst", "intel", "forensics", "business", "response"] as const;
export type AgentType = (typeof AGENT_TYPES)[number];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for a persisted incident id (UUID) — not "demo-incident" or a free-text title. */
export const isPersistedIncidentId = (id: string | null | undefined): id is string =>
  typeof id === "string" && UUID_RE.test(id.trim());

/** One agent's output. `confidence` is a 0-1 fraction. */
export interface AgentResult {
  agent_type: AgentType | string;
  agent_name?: string | null;
  status: "success" | "error" | string;
  generated_by: "gemini" | "fallback" | string;
  confidence: number;
  summary?: string | null;
  recommendations: unknown[];
  analysis: Record<string, unknown>;
}

export interface ConsensusFinding {
  source: string;
  finding: string;
  confidence: number;
}

export interface ConsensusRecommendation {
  priority: number;
  recommendation: string;
  source: string;
  category: string;
}

/** Orchestrator consensus. `confidence_score` is 0-1. */
export interface ConsensusReport {
  consensus_severity: string;
  threat_level: string;
  confidence_score: number;
  confidence_percent: number;
  agents_reporting: number;
  total_agents: number;
  executive_summary: string;
  key_findings: ConsensusFinding[];
  prioritized_recommendations: ConsensusRecommendation[];
  immediate_actions: string[];
  escalation_required: boolean;
  agent_agreement?: { level: string; score: number; agents_reporting: number; total_agents: number };
}

export interface AgentAnalysisResponse {
  incident_id: string;
  analysis_run_id?: string;
  analysis_timestamp?: string;
  analysis_duration_seconds?: number;
  generated_by: "gemini" | "fallback" | "mixed" | string;
  agent_results: Record<string, AgentResult>;
  analyses: Array<{
    agent_type: string;
    agent_name?: string | null;
    status: string;
    confidence_score: number; // 0-1
    recommendations: string[];
    summary?: string;
    generated_by: string;
  }>;
  consensus_report: ConsensusReport | null;
  persisted?: boolean;
  errors?: Array<{ agent: string; error: string }> | null;
}

export interface PersistedAnalysisRun {
  run_id: string | null;
  created_at: string | null;
  generated_by: string | null;
  analysis_duration_seconds?: number | null;
  consensus_report: ConsensusReport | null;
  agent_results: Record<string, AgentResult>;
}

export interface PersistedAnalysesResponse {
  incident_id: string;
  total_runs: number;
  total_records: number;
  latest: PersistedAnalysisRun | null;
  runs: PersistedAnalysisRun[];
}

/** Measured from incident_analyses. Rates are null until the agent has run. */
export interface AgentTelemetry {
  state: "idle" | "operational" | "error";
  runs_total: number;
  window_runs: number; // rates below cover this many most recent runs
  success_rate: number | null; // 0-1
  failed_runs: number;
  llm_runs: number;
  fallback_runs: number;
  avg_confidence_percent: number | null;
  last_run_at: string | null;
  last_status: string | null;
  last_generated_by: string | null;
  last_summary: string | null;
  last_incident_id: string | null;
  last_incident_title: string | null;
}

export interface AgentActivity {
  id: string;
  run_id: string | null;
  agent_type: AgentType | "consensus" | string;
  status: string | null;
  generated_by: string | null;
  summary: string | null;
  confidence_percent: number;
  incident_id: string;
  incident_title: string;
  created_at: string;
}

export interface AgentStatusResponse {
  agents: Record<string, { name: string; type: string; status: string; telemetry: AgentTelemetry }>;
  orchestrator_status: string;
  llm_configured: boolean;
  telemetry_source: string;
  summary: {
    runs_total: number;
    runs_last_24h: number;
    avg_duration_seconds: number | null;
    last_run_at: string | null;
  };
  recent_activity: AgentActivity[];
}

export interface DemoDiscussionResponse {
  status: string;
  incident_id: "demo";
  discussion: Array<{ agent: string; message: string; timestamp: string }>;
  generated_by: string;
}

export const agentsApi = {
  /** Run the real 5-agent orchestrator on a persisted incident (result is stored server-side). */
  analyze: async (
    incidentId: string,
    agents?: string[]
  ): Promise<AgentAnalysisResponse> => {
    const query = new URLSearchParams();
    // Omit `agents` for the full 5-agent run; pass a subset for a targeted run.
    (agents || []).forEach((a) => query.append("agents", a));
    const qs = query.toString();
    return apiClient.post<AgentAnalysisResponse>(
      `/agents/analyze/${encodeURIComponent(incidentId)}${qs ? `?${qs}` : ""}`
    );
  },

  /** Persisted analysis runs for an incident, newest first. */
  getAnalyses: async (incidentId: string, limit = 5): Promise<PersistedAnalysesResponse> => {
    return apiClient.get<PersistedAnalysesResponse>(
      `/agents/analyses/${encodeURIComponent(incidentId)}?limit=${limit}`
    );
  },

  /** Scripted demo discussion — only for when there is no persisted incident. */
  analyzeDemo: async (riskTitle: string): Promise<DemoDiscussionResponse> => {
    const query = new URLSearchParams({ risk_title: riskTitle });
    AGENT_TYPES.forEach((a) => query.append("agents", a));
    return apiClient.post<DemoDiscussionResponse>(`/agents/analyze/demo?${query.toString()}`);
  },

  /** Registered agents plus telemetry measured from persisted analysis runs. */
  getStatus: async (): Promise<AgentStatusResponse> => {
    return apiClient.get<AgentStatusResponse>("/agents/status");
  },

  query: async (data: {
    agent_type: string;
    query: string;
  }): Promise<{ response: string; agent: string }> => {
    return apiClient.post<{ response: string; agent: string }>(
      "/agents/query",
      data
    );
  },

  getCapabilities: async (): Promise<Record<string, unknown>> => {
    return apiClient.get<Record<string, unknown>>("/agents/capabilities");
  },
};

export const ledgerApi = {
  getStatus: async (): Promise<LedgerStats> => {
    return apiClient.get<LedgerStats>("/ledger/");
  },

  getBlocks: async (): Promise<LedgerBlock[]> => {
    const res = await apiClient.get<any>("/ledger/blocks");
    if (Array.isArray(res)) return res;
    if (res && Array.isArray(res.blocks)) return res.blocks;
    if (res && Array.isArray(res.items)) return res.items;
    return [];
  },

  /** Newest blocks first, plus the chain's total length. */
  getLatestBlocks: async (limit = 50): Promise<LedgerBlockPage> => {
    return apiClient.get<LedgerBlockPage>(`/ledger/blocks?order=desc&limit=${limit}`);
  },

  getBlock: async (index: number): Promise<LedgerBlock> => {
    return apiClient.get<LedgerBlock>(`/ledger/blocks/${index}`);
  },

  verify: async (): Promise<LedgerVerification> => {
    return apiClient.get<LedgerVerification>("/ledger/verify");
  },

  search: async (
    params: Record<string, string | number>
  ): Promise<LedgerBlock[]> => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => query.append(k, String(v)));
    return apiClient.get<LedgerBlock[]>(`/ledger/search?${query.toString()}`);
  },

  getAuditTrail: async (subject: string): Promise<LedgerBlock[]> => {
    return apiClient.get<LedgerBlock[]>(
      `/ledger/audit-trail?subject=${encodeURIComponent(subject)}`
    );
  },
};

export interface SecurityLogItem {
  id: string;
  source: string;
  category: string;
  severity: string;
  message: string;
  source_ip?: string | null;
  destination_ip?: string | null;
  username?: string | null;
  asset_id?: string | null;
  is_correlated?: string;
  created_at: string;
}

export interface LogStats {
  total: number;
  by_severity: Record<string, number>;
  by_source: Record<string, number>;
  recent_24h: number;
}

export const logsApi = {
  ingest: async (
    payload: Record<string, unknown> | { logs: Array<Record<string, unknown>> }
  ): Promise<{ ingested: number; ids: string[]; correlated_assets: number }> => {
    return apiClient.post("/logs/ingest", payload);
  },

  list: async (params?: {
    limit?: number;
    offset?: number;
    severity?: string;
    source?: string;
    asset_id?: string;
    search?: string;
  }): Promise<{
    items: SecurityLogItem[];
    total: number;
    limit: number;
    offset: number;
  }> => {
    const query = new URLSearchParams();
    if (params?.limit) query.append("limit", String(params.limit));
    if (params?.offset) query.append("offset", String(params.offset));
    if (params?.severity) query.append("severity", params.severity);
    if (params?.source) query.append("source", params.source);
    if (params?.asset_id) query.append("asset_id", params.asset_id);
    if (params?.search) query.append("search", params.search);
    const qs = query.toString();
    return apiClient.get(`/logs${qs ? `?${qs}` : ""}`);
  },

  stats: async (): Promise<LogStats> => {
    return apiClient.get<LogStats>("/logs/stats");
  },
};

export interface ReportSummary {
  generated_at: string;
  incidents: {
    total: number;
    open: number;
    resolved: number;
    by_severity: Record<string, number>;
    mttd_seconds: number | null;
    mttr_seconds: number | null;
  };
  risks: {
    total: number;
    by_severity: Record<string, number>;
    average_bwvs: number;
  };
  assets: {
    total: number;
    by_criticality: Record<string, number>;
    total_daily_revenue_impact: number;
  };
  security_logs: {
    total: number;
    by_severity: Record<string, number>;
  };
  ledger_blocks: {
    count: number;
    valid: boolean;
    blocks_verified: number;
  };
}

export const reportsApi = {
  summary: async (): Promise<ReportSummary> => {
    return apiClient.get<ReportSummary>("/reports/summary");
  },

  export: async (format: "json" | "csv" = "json"): Promise<Blob> => {
    const data = await apiClient.get<unknown>(`/reports/export?format=${format}`);
    const content =
      typeof data === "string" ? data : JSON.stringify(data, null, 2);
    return new Blob([content], {
      type: format === "csv" ? "text/csv;charset=utf-8;" : "application/json",
    });
  },
};

export interface PlatformSettingsPayload {
  settings: Record<string, unknown>;
  persisted_keys: number;
  updated_at?: string | null;
  updated_by?: string | null;
}

export const settingsApi = {
  get: async (): Promise<PlatformSettingsPayload> => {
    return apiClient.get<PlatformSettingsPayload>("/settings");
  },

  update: async (
    settings: Record<string, unknown>
  ): Promise<PlatformSettingsPayload> => {
    return apiClient.put<PlatformSettingsPayload>("/settings", { settings });
  },
};

// ─── ML INFERENCE (real trained models; see backend/app/services/ml_service.py) ───

/**
 * One trained model as reported by GET /api/ml/health. Metric fields are the
 * held-out test metrics recorded in model_metadata.json at training time
 * (0-1 fractions); which ones are present depends on the model.
 */
export interface MlModelTelemetry {
  key: "intrusion_xgb" | "anomaly_iforest" | "vuln_exploit_gb" | string;
  name?: string;
  artifact?: string;
  dataset?: string;
  loaded: boolean;
  load_error?: string;
  train_rows?: number;
  test_rows?: number;
  classes?: string[];
  features?: string[];
  accuracy?: number;
  f1_weighted?: number;
  precision_weighted?: number;
  recall_weighted?: number;
  roc_auc_ovr?: number;
  roc_auc?: number;
  pr_auc?: number;
  f1_binary?: number;
  precision_binary?: number;
  recall_binary?: number;
  false_positive_rate?: number;
}

export interface MlHealth {
  status: "HEALTHY" | "DEGRADED" | string;
  model_version: string | null;
  trained_at: string | null;
  loaded_at: string | null;
  models_loaded: number;
  models_expected: number;
  predictions_served: number;
  predictions_by_endpoint: Record<string, number>;
  metrics_source: string;
  drift_monitoring: string;
  load_errors: Record<string, string> | null;
  models: MlModelTelemetry[];
}

/** UNSW-NB15 flow features (aliases flow_duration / flow_pkts_s / syn_flag_cnt also accepted). */
export type FlowFeatures = Record<string, number | string>;

export interface FlowPrediction {
  predicted_class: string;
  is_attack: boolean;
  confidence: number; // 0-1
  class_probabilities: Record<string, number>;
  anomaly_score: number | null; // 0-1
  anomaly_raw_score: number | null;
  is_anomaly: boolean | null;
  model_version: string | null;
  defaulted_features: string[];
  ignored_features: string[];
  predictions_served: number;
}

export interface VulnerabilityFeatures {
  epss?: number; // 0-1
  epss_percentile?: number; // 0-1
  cvss_score?: number; // 0-10
}

export interface VulnerabilityPrediction {
  exploit_probability: number; // 0-1, relative (not calibrated)
  predicted_kev: boolean;
  risk_tier: "critical" | "high" | "medium" | "low";
  threshold: number;
  calibration_note: string;
  defaulted_features: string[];
  predictions_served: number;
}

export const mlApi = {
  /** Loaded models + recorded held-out metrics. Public endpoint. */
  health: async (): Promise<MlHealth> => {
    return apiClient.get<MlHealth>("/ml/health");
  },

  /** XGBoost intrusion class + Isolation Forest anomaly score for one flow. Requires auth. */
  predictFlow: async (features: FlowFeatures): Promise<FlowPrediction> => {
    return apiClient.post<FlowPrediction>("/ml/predict", features);
  },

  /** Gradient Boosting exploitability (KEV likelihood) from EPSS + CVSS. Requires auth. */
  predictVulnerability: async (
    features: VulnerabilityFeatures
  ): Promise<VulnerabilityPrediction> => {
    return apiClient.post<VulnerabilityPrediction>("/ml/predict-vulnerability", features);
  },
};

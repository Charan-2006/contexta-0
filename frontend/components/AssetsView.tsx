"use client";

import { useState, useEffect } from "react";
import {
  Server,
  Database,
  Shield,
  AlertCircle,
  Loader2,
  RefreshCw,
  Plus,
  Trash2,
  Edit2,
  X,
  Laptop,
  Cloud,
} from "lucide-react";
import { assetsApi, risksApi, type Asset as ApiAsset } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { parseApiDate } from "@/lib/time";
import { useToast } from "@/components/common/Toast";
import { SkeletonRows } from "@/components/soc/SocPrimitives";

const C = {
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
  purple: "#A78BFA",
  green: "#22C55E",
  warning: "#F59E0B",
  red: "#EF4444",
};

interface DisplayAsset {
  id: string;
  name: string;
  type: string;
  /** null when risk data could not be loaded. */
  status: "healthy" | "warning" | "critical" | null;
  vulnerabilities: number | null;
  lastScanned: string;
  owner: string;
  location: string;
  osVersion: string;
  criticality: string;
  raw: ApiAsset;
}

/** Open risks on one asset: how many, and the highest BWVS. */
interface AssetRisk {
  count: number;
  maxBwvs: number;
}

const CLOSED_RISK = new Set(["mitigated", "accepted", "transferred", "resolved", "closed"]);

async function loadRisksByAsset(): Promise<Map<string, AssetRisk>> {
  const byAsset = new Map<string, AssetRisk>();
  for (let page = 1; page <= 10; page++) {
    const risks = await risksApi.list({ page, page_size: 100 });
    for (const r of risks) {
      if (!r.asset_id || CLOSED_RISK.has(String(r.status).toLowerCase())) continue;
      const entry = byAsset.get(r.asset_id) || { count: 0, maxBwvs: 0 };
      byAsset.set(r.asset_id, { count: entry.count + 1, maxBwvs: Math.max(entry.maxBwvs, r.bwvs_score) });
    }
    if (risks.length < 100) break;
  }
  return byAsset;
}

function mapAssetStatus(maxBwvs: number): "healthy" | "warning" | "critical" {
  return maxBwvs >= 80 ? "critical" : maxBwvs >= 60 ? "warning" : "healthy";
}

function mapApiAsset(asset: ApiAsset, risks: Map<string, AssetRisk> | null): DisplayAsset {
  const risk = risks?.get(asset.id) || { count: 0, maxBwvs: 0 };
  return {
    id: asset.id,
    name: asset.name,
    type:
      (asset.asset_type || "server").charAt(0).toUpperCase() +
      (asset.asset_type || "server").slice(1).replace(/_/g, " "),
    status: risks ? mapAssetStatus(risk.maxBwvs) : null,
    vulnerabilities: risks ? risk.count : null,
    lastScanned: parseApiDate(asset.updated_at)?.toLocaleDateString() || "N/A",
    owner: asset.owner || asset.department || "Unassigned",
    location: asset.location || "N/A",
    osVersion: asset.operating_system || "Unknown",
    criticality: asset.criticality || "dev_test",
    raw: asset,
  };
}

export default function AssetsView() {
  const toast = useToast();
  const [assets, setAssets] = useState<DisplayAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Modal states
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<DisplayAsset | null>(null);
  const [formLoading, setFormLoading] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    asset_type: "server",
    criticality: "core_backend",
    owner: "Security Ops",
    business_unit: "Infrastructure",
    ip_address: "10.0.0.1",
    location: "US-EAST-1",
    os: "Ubuntu 22.04 LTS",
  });

  const fetchAssets = async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const [response, risks] = await Promise.all([
        assetsApi.list({ page_size: 100 }),
        loadRisksByAsset().catch(() => null),
      ]);
      setAssets((response || []).map((a) => mapApiAsset(a, risks)));
      if (!risks) setError("Risk data could not be loaded, so asset status is not shown.");
    } catch (err: unknown) {
      setError(errorText(err, "Assets could not be loaded"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchAssets();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormLoading(true);
    try {
      await assetsApi.create({
        name: formData.name,
        asset_type: formData.asset_type,
        criticality: formData.criticality,
        owner: formData.owner,
        business_unit: formData.business_unit,
        ip_address: formData.ip_address,
        location: formData.location,
        os: formData.os,
      });
      toast.success(formData.name, "Asset registered");
      setIsCreateOpen(false);
      setFormData({
        name: "",
        asset_type: "server",
        criticality: "core_backend",
        owner: "Security Ops",
        business_unit: "Infrastructure",
        ip_address: "10.0.0.1",
        location: "US-EAST-1",
        os: "Ubuntu 22.04 LTS",
      });
      await fetchAssets(true);
    } catch (err: unknown) {
      toast.error(err, "Asset could not be created");
    } finally {
      setFormLoading(false);
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAsset) return;
    setFormLoading(true);
    try {
      await assetsApi.update(editingAsset.id, {
        name: formData.name,
        criticality: formData.criticality,
        owner: formData.owner,
        business_unit: formData.business_unit,
        location: formData.location,
      });
      toast.success(formData.name, "Asset updated");
      setEditingAsset(null);
      await fetchAssets(true);
    } catch (err: unknown) {
      toast.error(err, "Asset could not be updated");
    } finally {
      setFormLoading(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to delete asset "${name}"?`)) return;
    try {
      await assetsApi.delete(id);
      toast.success(name, "Asset deleted");
      await fetchAssets(true);
    } catch (err: unknown) {
      toast.error(err, "Asset could not be deleted");
    }
  };

  const openEditModal = (asset: DisplayAsset) => {
    setEditingAsset(asset);
    setFormData({
      name: asset.name,
      asset_type: asset.raw.asset_type || "server",
      criticality: asset.criticality,
      owner: asset.owner,
      business_unit: asset.raw.business_unit || "Infrastructure",
      ip_address: asset.raw.ip_address || "10.0.0.1",
      location: asset.location,
      os: asset.osVersion,
    });
  };

  const getTypeIcon = (type: string) => {
    const t = type.toLowerCase();
    if (t.includes("server")) return <Server className="w-4 h-4 text-cyan-400" />;
    if (t.includes("database")) return <Database className="w-4 h-4 text-purple-400" />;
    if (t.includes("workstation")) return <Laptop className="w-4 h-4 text-blue-400" />;
    if (t.includes("cloud")) return <Cloud className="w-4 h-4 text-teal-400" />;
    return <Shield className="w-4 h-4 text-indigo-400" />;
  };

  const healthyCount = assets.filter((a) => a.status === "healthy").length;
  const warningCount = assets.filter((a) => a.status === "warning").length;
  const criticalCount = assets.filter((a) => a.status === "critical").length;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <div className="text-white text-base font-bold tracking-widest uppercase flex items-center gap-2">
            <Server className="w-4 h-4 text-cyan-400" /> ASSET INVENTORY & TOPOLOGY
          </div>
          {loading && (
            <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          )}
        </div>
        <div className="flex items-center space-x-2">
          <button
            onClick={() => fetchAssets(true)}
            disabled={refreshing || loading}
            style={{
              background: C.surface,
              border: `1px solid ${C.border}`,
              color: C.muted,
            }}
            className="px-3 py-1.5 rounded text-xs font-mono tracking-wider hover:text-white hover:border-cyan-400 transition flex items-center space-x-1.5"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${refreshing ? "animate-spin text-cyan-400" : ""}`}
            />
            <span>REFRESH</span>
          </button>
          <button
            onClick={() => {
              setFormData({
                name: "",
                asset_type: "server",
                criticality: "core_backend",
                owner: "Security Ops",
                business_unit: "Infrastructure",
                ip_address: "10.0.0.1",
                location: "US-EAST-1",
                os: "Ubuntu 22.04 LTS",
              });
              setIsCreateOpen(true);
            }}
            style={{
              background: `${C.accent}22`,
              border: `1px solid ${C.accent}55`,
              color: C.accent,
            }}
            className="px-3 py-1.5 rounded text-xs font-mono font-semibold tracking-wider hover:brightness-125 transition flex items-center space-x-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>ADD ASSET</span>
          </button>
        </div>
      </div>

      {/* Error alert */}
      {error && (
        <div
          style={{
            background: "rgba(239,68,68,0.12)",
            border: "1px solid rgba(239,68,68,0.35)",
            color: "#EF4444",
          }}
          className="p-3 rounded text-xs flex items-center justify-between font-mono"
        >
          <span>{error}</span>
          <button
            onClick={() => fetchAssets(true)}
            className="underline hover:text-red-300 ml-4"
          >
            RETRY
          </button>
        </div>
      )}

      {/* Summary StatCards */}
      <div className="grid grid-cols-4 gap-3">
        <div
          style={{
            background: C.card,
            border: `1px solid ${C.border}`,
            borderRadius: 8,
            padding: 14,
          }}
        >
          <div style={{ color: C.muted, fontSize: 10, letterSpacing: 1.5, fontWeight: 700 }}>
            TOTAL ASSETS
          </div>
          <div
            style={{
              color: C.cyan,
              fontSize: 26,
              fontWeight: 700,
              fontFamily: "'JetBrains Mono', monospace",
              lineHeight: 1.2,
              marginTop: 4,
            }}
          >
            {assets.length}
          </div>
          <div style={{ color: C.dim, fontSize: 10, marginTop: 2 }}>Registered infrastructure</div>
        </div>

        <div
          style={{
            background: C.card,
            border: `1px solid ${C.border}`,
            borderRadius: 8,
            padding: 14,
          }}
        >
          <div style={{ color: C.muted, fontSize: 10, letterSpacing: 1.5, fontWeight: 700 }}>
            HEALTHY
          </div>
          <div
            style={{
              color: C.green,
              fontSize: 26,
              fontWeight: 700,
              fontFamily: "'JetBrains Mono', monospace",
              lineHeight: 1.2,
              marginTop: 4,
            }}
          >
            {healthyCount}
          </div>
          <div style={{ color: C.dim, fontSize: 10, marginTop: 2 }}>Highest open risk below 60</div>
        </div>

        <div
          style={{
            background: C.card,
            border: `1px solid ${C.border}`,
            borderRadius: 8,
            padding: 14,
          }}
        >
          <div style={{ color: C.muted, fontSize: 10, letterSpacing: 1.5, fontWeight: 700 }}>
            WARNING
          </div>
          <div
            style={{
              color: C.warning,
              fontSize: 26,
              fontWeight: 700,
              fontFamily: "'JetBrains Mono', monospace",
              lineHeight: 1.2,
              marginTop: 4,
            }}
          >
            {warningCount}
          </div>
          <div style={{ color: C.dim, fontSize: 10, marginTop: 2 }}>Highest open risk 60-79</div>
        </div>

        <div
          style={{
            background: C.card,
            border: `1px solid ${criticalCount > 0 ? `${C.red}55` : C.border}`,
            borderRadius: 8,
            padding: 14,
            boxShadow: criticalCount > 0 ? "0 0 14px rgba(239,68,68,0.15)" : "none",
          }}
        >
          <div style={{ color: C.muted, fontSize: 10, letterSpacing: 1.5, fontWeight: 700 }}>
            CRITICAL
          </div>
          <div
            style={{
              color: C.red,
              fontSize: 26,
              fontWeight: 700,
              fontFamily: "'JetBrains Mono', monospace",
              lineHeight: 1.2,
              marginTop: 4,
            }}
          >
            {criticalCount}
          </div>
          <div style={{ color: C.dim, fontSize: 10, marginTop: 2 }}>Highest open risk 80 or above</div>
        </div>
      </div>

      {/* Assets Table */}
      <div
        style={{
          background: C.card,
          border: `1px solid ${C.border}`,
          borderRadius: 8,
          overflow: "hidden",
        }}
      >
        {loading && assets.length === 0 ? (
          <div className="p-4"><SkeletonRows rows={8} height={36} /></div>
        ) : assets.length === 0 && error ? (
          <div className="p-12 text-center text-slate-400 text-xs">Assets are unavailable right now.</div>
        ) : assets.length === 0 ? (
          <div className="p-12 text-center text-slate-400 font-mono">
            <Shield className="w-10 h-10 text-slate-500 mx-auto mb-2 opacity-60" />
            <p className="text-sm font-semibold text-slate-300">NO ASSETS REGISTERED</p>
            <p className="text-xs text-slate-500 mt-1">Click &ldquo;ADD ASSET&rdquo; above to register an infrastructure node.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead
                style={{
                  background: C.surface,
                  borderBottom: `1px solid ${C.border}`,
                }}
              >
                <tr>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>ASSET NAME</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>TYPE</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>CRITICALITY</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>STATUS</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>OPEN RISKS</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>LOCATION</th>
                  <th className="px-4 py-3 text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>OWNER</th>
                  <th className="px-4 py-3 text-right text-xs font-bold tracking-wider" style={{ color: C.muted, fontSize: 10 }}>ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "rgba(99,102,241,0.15)" }}>
                {assets.map((asset) => {
                  const statusColor =
                    asset.status === "critical"
                      ? C.red
                      : asset.status === "warning"
                      ? C.warning
                      : asset.status === "healthy"
                      ? C.green
                      : C.dim;

                  return (
                    <tr
                      key={asset.id}
                      className="hover:bg-indigo-950/20 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center space-x-2.5">
                          <div className="p-1.5 rounded bg-slate-900/60 border border-indigo-500/30">
                            {getTypeIcon(asset.type)}
                          </div>
                          <div>
                            <div className="font-semibold text-xs text-white">
                              {asset.name}
                            </div>
                            <div
                              className="text-[10px] font-mono text-slate-500 truncate max-w-[140px]"
                              title={asset.id}
                            >
                              {asset.id}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-300">
                        {asset.type}
                      </td>
                      <td className="px-4 py-3 text-xs font-mono text-indigo-300">
                        {asset.criticality}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          style={{
                            background: statusColor + "18",
                            border: `1px solid ${statusColor}55`,
                            color: statusColor,
                            fontFamily: "'JetBrains Mono', monospace",
                          }}
                          className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider"
                        >
                          {asset.status || "unknown"}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center space-x-1 font-mono text-xs">
                          {(asset.vulnerabilities ?? 0) > 0 && (
                            <AlertCircle className="w-3.5 h-3.5 text-red-400" />
                          )}
                          <span
                            className={
                              (asset.vulnerabilities ?? 0) > 0
                                ? "text-red-400 font-bold"
                                : "text-slate-400"
                            }
                          >
                            {asset.vulnerabilities ?? "—"}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-400 font-mono">
                        {asset.location}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-300">
                        {asset.owner}
                      </td>
                      <td className="px-4 py-3 text-right space-x-2">
                        <button
                          onClick={() => openEditModal(asset)}
                          className="p-1 text-slate-400 hover:text-cyan-400 transition"
                          title="Edit Asset"
                        >
                          <Edit2 className="w-3.5 h-3.5 inline" />
                        </button>
                        <button
                          onClick={() => handleDelete(asset.id, asset.name)}
                          className="p-1 text-slate-400 hover:text-red-400 transition"
                          title="Delete Asset"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Cyber Modal */}
      {(isCreateOpen || editingAsset) && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div
            style={{
              background: C.surface,
              border: `1px solid ${C.border2}`,
              boxShadow: "0 0 30px rgba(34,211,238,0.12)",
            }}
            className="rounded-xl p-5 w-full max-w-md text-white font-sans"
          >
            <div className="flex justify-between items-center mb-4 pb-3 border-b border-indigo-500/25">
              <h3 className="text-sm font-bold tracking-wider uppercase text-white font-mono flex items-center gap-2">
                <span className="text-cyan-400">◈</span>
                {editingAsset ? "Edit Asset Configuration" : "Register New Asset"}
              </h3>
              <button
                onClick={() => {
                  setIsCreateOpen(false);
                  setEditingAsset(null);
                }}
                className="text-slate-400 hover:text-white p-1 rounded hover:bg-slate-800 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={editingAsset ? handleUpdate : handleCreate} className="space-y-3">
              <div>
                <label className="block text-[11px] font-mono tracking-wider text-slate-300 mb-1">
                  ASSET NAME
                </label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  style={{
                    background: C.card,
                    borderColor: C.border,
                  }}
                  className="w-full border rounded px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400 font-mono"
                  placeholder="e.g. Core Auth Gateway"
                />
              </div>
              {!editingAsset && (
                <div>
                  <label className="block text-[11px] font-mono tracking-wider text-slate-300 mb-1">
                    ASSET TYPE
                  </label>
                  <select
                    value={formData.asset_type}
                    onChange={(e) => setFormData({ ...formData, asset_type: e.target.value })}
                    style={{
                      background: C.card,
                      borderColor: C.border,
                    }}
                    className="w-full border rounded px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400 font-mono"
                  >
                    <option value="server">Server</option>
                    <option value="database">Database</option>
                    <option value="workstation">Workstation</option>
                    <option value="cloud_service">Cloud Service</option>
                    <option value="network_device">Network Device</option>
                  </select>
                </div>
              )}
              <div>
                <label className="block text-[11px] font-mono tracking-wider text-slate-300 mb-1">
                  CRITICALITY TIER
                </label>
                <select
                  value={formData.criticality}
                  onChange={(e) => setFormData({ ...formData, criticality: e.target.value })}
                  style={{
                    background: C.card,
                    borderColor: C.border,
                  }}
                  className="w-full border rounded px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400 font-mono"
                >
                  <option value="payment_payroll">Payment / Payroll (Top Critical)</option>
                  <option value="core_backend">Core Backend</option>
                  <option value="crm_hr">CRM / HR</option>
                  <option value="dev_test">Dev / Test</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-mono tracking-wider text-slate-300 mb-1">
                    OWNER
                  </label>
                  <input
                    type="text"
                    value={formData.owner}
                    onChange={(e) => setFormData({ ...formData, owner: e.target.value })}
                    style={{
                      background: C.card,
                      borderColor: C.border,
                    }}
                    className="w-full border rounded px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono tracking-wider text-slate-300 mb-1">
                    LOCATION / ZONE
                  </label>
                  <input
                    type="text"
                    value={formData.location}
                    onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                    style={{
                      background: C.card,
                      borderColor: C.border,
                    }}
                    className="w-full border rounded px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400 font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end space-x-2 pt-3 border-t border-indigo-500/20">
                <button
                  type="button"
                  onClick={() => {
                    setIsCreateOpen(false);
                    setEditingAsset(null);
                  }}
                  style={{
                    background: C.card,
                    borderColor: C.border,
                  }}
                  className="px-3 py-1.5 rounded text-xs font-mono text-slate-300 hover:text-white border"
                >
                  CANCEL
                </button>
                <button
                  type="submit"
                  disabled={formLoading}
                  style={{
                    background: `${C.accent}22`,
                    borderColor: `${C.accent}66`,
                    color: C.accent,
                  }}
                  className="px-4 py-1.5 rounded text-xs font-mono font-bold tracking-wider border hover:brightness-125 transition flex items-center space-x-1"
                >
                  {formLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingAsset ? "SAVE CHANGES" : "CREATE ASSET"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

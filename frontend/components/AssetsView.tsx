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
import { assetsApi, type Asset as ApiAsset, type AssetCreate } from "@/lib/api";

interface DisplayAsset {
  id: string;
  name: string;
  type: string;
  status: "healthy" | "warning" | "critical";
  vulnerabilities: number;
  lastScanned: string;
  owner: string;
  location: string;
  osVersion: string;
  criticality: string;
  raw: ApiAsset;
}

function mapAssetStatus(
  criticality: string,
  vulnCount?: number,
): "healthy" | "warning" | "critical" {
  if (criticality === "payment_payroll" || (vulnCount && vulnCount > 5))
    return "critical";
  if (criticality === "core_backend" || (vulnCount && vulnCount > 2))
    return "warning";
  return "healthy";
}

function mapApiAsset(asset: ApiAsset): DisplayAsset {
  return {
    id: asset.id,
    name: asset.name,
    type:
      (asset.asset_type || "server").charAt(0).toUpperCase() +
      (asset.asset_type || "server").slice(1).replace(/_/g, " "),
    status: mapAssetStatus(asset.criticality, asset.vulnerabilities_count),
    vulnerabilities: asset.vulnerabilities_count || 0,
    lastScanned: asset.updated_at
      ? new Date(asset.updated_at).toLocaleDateString()
      : "N/A",
    owner: asset.owner || asset.department || "Unassigned",
    location: asset.location || "N/A",
    osVersion: asset.operating_system || "Linux",
    criticality: asset.criticality || "dev_test",
    raw: asset,
  };
}

export default function AssetsView() {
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

      const response = await assetsApi.list({ page_size: 100 });
      setAssets((response || []).map(mapApiAsset));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to load assets";
      setError(msg);
      console.error("Assets API error:", err);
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
      const msg = err instanceof Error ? err.message : "Failed to create asset";
      alert(msg);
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
      setEditingAsset(null);
      await fetchAssets(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to update asset";
      alert(msg);
    } finally {
      setFormLoading(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to delete asset "${name}"?`)) return;
    try {
      await assetsApi.delete(id);
      await fetchAssets(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to delete asset";
      alert(msg);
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

  const getStatusBadgeColor = (status: string) => {
    switch (status) {
      case "healthy":
        return "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400";
      case "warning":
        return "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400";
      case "critical":
        return "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400";
      default:
        return "bg-gray-100 text-gray-800 dark:text-white";
    }
  };

  const getTypeIcon = (type: string) => {
    const t = type.toLowerCase();
    if (t.includes("server")) return <Server className="w-5 h-5" />;
    if (t.includes("database")) return <Database className="w-5 h-5" />;
    if (t.includes("workstation")) return <Laptop className="w-5 h-5" />;
    if (t.includes("cloud")) return <Cloud className="w-5 h-5" />;
    return <Shield className="w-5 h-5" />;
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">
            Assets Inventory
          </h1>
          {loading && (
            <Loader2 className="w-5 h-5 animate-spin text-gray-400" />
          )}
        </div>
        <div className="flex items-center space-x-2">
          <button
            onClick={() => fetchAssets(true)}
            disabled={refreshing || loading}
            className="px-4 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors flex items-center space-x-2"
          >
            <RefreshCw
              className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`}
            />
            <span>Refresh</span>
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
            className="px-4 py-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-md text-sm font-medium transition-colors flex items-center space-x-1"
          >
            <Plus className="w-4 h-4" />
            <span>Add Asset</span>
          </button>
        </div>
      </div>

      {/* Error alert */}
      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-lg text-red-400 flex items-center justify-between">
          <span>{error}</span>
          <button
            onClick={() => fetchAssets(true)}
            className="text-sm underline hover:text-red-300"
          >
            Retry
          </button>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-4 gap-4">
        <div className="bg-white dark:bg-gray-800 p-4 rounded-lg border border-gray-200 dark:border-gray-700">
          <div className="text-sm text-gray-600 dark:text-gray-400">
            Total Assets
          </div>
          <div className="text-2xl font-bold text-gray-900 dark:text-white mt-1">
            {assets.length}
          </div>
        </div>
        <div className="bg-white dark:bg-gray-800 p-4 rounded-lg border border-gray-200 dark:border-gray-700">
          <div className="text-sm text-gray-600 dark:text-gray-400">Healthy</div>
          <div className="text-2xl font-bold text-green-600 mt-1">
            {assets.filter((a) => a.status === "healthy").length}
          </div>
        </div>
        <div className="bg-white dark:bg-gray-800 p-4 rounded-lg border border-gray-200 dark:border-gray-700">
          <div className="text-sm text-gray-600 dark:text-gray-400">Warning</div>
          <div className="text-2xl font-bold text-yellow-600 mt-1">
            {assets.filter((a) => a.status === "warning").length}
          </div>
        </div>
        <div className="bg-white dark:bg-gray-800 p-4 rounded-lg border border-gray-200 dark:border-gray-700">
          <div className="text-sm text-gray-600 dark:text-gray-400">Critical</div>
          <div className="text-2xl font-bold text-red-600 mt-1">
            {assets.filter((a) => a.status === "critical").length}
          </div>
        </div>
      </div>

      {/* Assets Table */}
      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden">
        {loading && assets.length === 0 ? (
          <div className="p-12 text-center text-gray-500 flex flex-col items-center">
            <Loader2 className="w-8 h-8 animate-spin text-cyan-500 mb-2" />
            Loading assets from backend...
          </div>
        ) : assets.length === 0 ? (
          <div className="p-12 text-center text-gray-500">
            <Shield className="w-12 h-12 text-gray-400 mx-auto mb-3" />
            <p className="text-base font-medium">No assets registered yet.</p>
            <p className="text-sm text-gray-400 mt-1">Click &ldquo;Add Asset&rdquo; above to register your first critical asset.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 dark:bg-gray-900/50 border-b border-gray-200 dark:border-gray-700">
                <tr>
                  <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900 dark:text-white">
                    Asset Name
                  </th>
                  <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900 dark:text-white">
                    Type
                  </th>
                  <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900 dark:text-white">
                    Criticality
                  </th>
                  <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900 dark:text-white">
                    Status
                  </th>
                  <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900 dark:text-white">
                    Vulns
                  </th>
                  <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900 dark:text-white">
                    Location
                  </th>
                  <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900 dark:text-white">
                    Owner
                  </th>
                  <th className="px-6 py-3 text-right text-sm font-semibold text-gray-900 dark:text-white">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                {assets.map((asset) => (
                  <tr
                    key={asset.id}
                    className="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                  >
                    <td className="px-6 py-4 text-sm">
                      <div className="flex items-center space-x-2">
                        <div className="text-gray-400">
                          {getTypeIcon(asset.type)}
                        </div>
                        <div>
                          <div className="font-medium text-gray-900 dark:text-white">
                            {asset.name}
                          </div>
                          <div className="text-xs text-gray-500 font-mono">{asset.id}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600 dark:text-gray-300">
                      {asset.type}
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600 dark:text-gray-300 font-mono text-xs">
                      {asset.criticality}
                    </td>
                    <td className="px-6 py-4 text-sm">
                      <span
                        className={`px-3 py-1 rounded-full text-xs font-semibold ${getStatusBadgeColor(asset.status)}`}
                      >
                        {asset.status.charAt(0).toUpperCase() +
                          asset.status.slice(1)}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-sm">
                      <div className="flex items-center space-x-1">
                        {asset.vulnerabilities > 0 && (
                          <AlertCircle className="w-4 h-4 text-red-500" />
                        )}
                        <span className="text-gray-900 dark:text-white font-medium">
                          {asset.vulnerabilities}
                        </span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600 dark:text-gray-300">
                      {asset.location}
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600 dark:text-gray-300">
                      {asset.owner}
                    </td>
                    <td className="px-6 py-4 text-sm text-right space-x-2">
                      <button
                        onClick={() => openEditModal(asset)}
                        className="p-1 text-gray-400 hover:text-cyan-400 transition"
                        title="Edit Asset"
                      >
                        <Edit2 className="w-4 h-4 inline" />
                      </button>
                      <button
                        onClick={() => handleDelete(asset.id, asset.name)}
                        className="p-1 text-gray-400 hover:text-red-400 transition"
                        title="Delete Asset"
                      >
                        <Trash2 className="w-4 h-4 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {(isCreateOpen || editingAsset) && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 w-full max-w-md shadow-2xl text-white">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold">
                {editingAsset ? "Edit Asset" : "Register New Asset"}
              </h3>
              <button
                onClick={() => {
                  setIsCreateOpen(false);
                  setEditingAsset(null);
                }}
                className="text-gray-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={editingAsset ? handleUpdate : handleCreate} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1">Asset Name</label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full bg-gray-800 border border-gray-700 rounded px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
                  placeholder="e.g. Core Auth Gateway"
                />
              </div>
              {!editingAsset && (
                <div>
                  <label className="block text-xs font-medium text-gray-300 mb-1">Asset Type</label>
                  <select
                    value={formData.asset_type}
                    onChange={(e) => setFormData({ ...formData, asset_type: e.target.value })}
                    className="w-full bg-gray-800 border border-gray-700 rounded px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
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
                <label className="block text-xs font-medium text-gray-300 mb-1">Criticality</label>
                <select
                  value={formData.criticality}
                  onChange={(e) => setFormData({ ...formData, criticality: e.target.value })}
                  className="w-full bg-gray-800 border border-gray-700 rounded px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
                >
                  <option value="payment_payroll">Payment / Payroll (Top Critical)</option>
                  <option value="core_backend">Core Backend</option>
                  <option value="crm_hr">CRM / HR</option>
                  <option value="dev_test">Dev / Test</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-gray-300 mb-1">Owner</label>
                  <input
                    type="text"
                    value={formData.owner}
                    onChange={(e) => setFormData({ ...formData, owner: e.target.value })}
                    className="w-full bg-gray-800 border border-gray-700 rounded px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-300 mb-1">Location</label>
                  <input
                    type="text"
                    value={formData.location}
                    onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                    className="w-full bg-gray-800 border border-gray-700 rounded px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>
              <div className="flex justify-end space-x-2 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setIsCreateOpen(false);
                    setEditingAsset(null);
                  }}
                  className="px-4 py-2 bg-gray-800 hover:bg-gray-700 rounded text-sm text-gray-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formLoading}
                  className="px-4 py-2 bg-cyan-600 hover:bg-cyan-700 rounded text-sm font-semibold text-white flex items-center space-x-1"
                >
                  {formLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{editingAsset ? "Save Changes" : "Create Asset"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

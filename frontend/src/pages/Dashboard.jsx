import { useState, useEffect, useCallback } from "react";
import {
  ShieldCheck,
  ShieldAlert,
  Globe,
  Clock,
  DatabaseZap,
  FileSearch,
  AlertTriangle,
  Loader2,
  RotateCcw,
} from "lucide-react";

import { alertsApi, scanApi } from "../services/api";
import { useToast } from "../components/Toast";
import StatCard from "../components/StatCard";
import AlertRow from "../components/AlertRow";
import FilterBar from "../components/FilterBar";
import ScanStatus from "../components/ScanStatus";
import RemediationModal from "../components/RemediationModal";

const AUTO_REFRESH_INTERVAL = 30000;

function useAlerts(filters) {
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetch = useCallback(async () => {
    try {
      setError(null);
      const params = {};
      if (filters.type) params.type = filters.type;
      if (filters.severity) params.severity = filters.severity;
      if (filters.status) params.status = filters.status;

      const data = await alertsApi.getAll(params);
      const list = Array.isArray(data) ? data : data?.alerts ?? [];
      setAlerts(list);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    setLoading(true);
    fetch();
  }, [fetch]);

  useEffect(() => {
    const id = setInterval(fetch, AUTO_REFRESH_INTERVAL);
    return () => clearInterval(id);
  }, [fetch]);

  return { alerts, loading, error, refetch: fetch };
}

function computeStats(alerts) {
  return {
    total: alerts.length,
    open: alerts.filter(
      (a) => a.status !== "dismissed" && a.status !== "resolved"
    ).length,
    publicDocs: alerts.filter((a) => a.type === "public_document").length,
    unused: alerts.filter((a) => a.type === "unused_document").length,
    tableSensitive: alerts.filter((a) => a.type === "sensitive_table_data").length,
    pageSensitive: alerts.filter((a) => a.type === "sensitive_page_content").length,
    critical: alerts.filter(
      (a) => a.severity === "critical" || a.severity === "high"
    ).length,
  };
}

export default function Dashboard() {
  const { show } = useToast();

  const [filters, setFilters] = useState({
    status: "open",
    type: "",
    severity: "",
    search: "",
  });

  const [remediateTarget, setRemediateTarget] = useState(null);
  const [scanStatus, setScanStatus] = useState({
    status: "idle",
    lastScan: null,
  });
  const [triggering, setTriggering] = useState(false);

  const { alerts, loading, error, refetch } = useAlerts(filters);

  const visible = alerts.filter((a) => {
    if (!filters.search) return true;
    const q = filters.search.toLowerCase();
    return (
      a.description?.toLowerCase().includes(q) ||
      a.documentName?.toLowerCase().includes(q) ||
      a.type?.toLowerCase().includes(q)
    );
  });

  const stats = computeStats(alerts);

  useEffect(() => {
    async function pollScan() {
      try {
        const s = await scanApi.getStatus();
        setScanStatus(s);
      } catch {}
    }

    pollScan();
    const id = setInterval(pollScan, 10000);
    return () => clearInterval(id);
  }, []);

  async function triggerScan() {
    setTriggering(true);
    try {
      await scanApi.trigger();
      show("Scan triggered successfully.", "success");
      setTimeout(refetch, 3000);
    } catch (err) {
      show(`Scan failed: ${err.message}`, "error");
    } finally {
      setTriggering(false);
    }
  }

  async function dismissAlert(id) {
    try {
      await alertsApi.dismiss(id);
      show("Alert dismissed", "info");
      refetch();
    } catch (err) {
      show(`Error: ${err.message}`, "error");
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#0f172a] via-[#020617] to-black text-white font-sans">

      {/* Glow Background */}
      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute top-[-100px] left-[-100px] w-[400px] h-[400px] bg-purple-600/20 blur-[120px] rounded-full animate-pulse" />
        <div className="absolute bottom-[-120px] right-[-120px] w-[400px] h-[400px] bg-cyan-500/20 blur-[120px] rounded-full animate-pulse" />
      </div>

      {/* Header */}
      <header className="border-b border-white/10 bg-black/30 backdrop-blur-xl">
        <div className="max-w-screen-xl mx-auto px-6 py-4 flex justify-between items-center">

          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-gradient-to-br from-purple-500 to-cyan-500 shadow-lg">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>

            <div>
              <h1 className="text-lg font-bold bg-gradient-to-r from-purple-400 to-cyan-400 bg-clip-text text-transparent">
                SecureCoda
              </h1>
              <p className="text-xs text-zinc-400">
                Security Intelligence Dashboard
              </p>
            </div>
          </div>

          <ScanStatus
            status={scanStatus.status}
            lastScan={scanStatus.lastScan}
            onTrigger={triggerScan}
            triggering={triggering}
          />
        </div>
      </header>

      {/* Main */}
      <main className="max-w-screen-xl mx-auto px-6 py-8 space-y-6">

        {/* Stats */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          <StatCard label="Open Alerts" value={stats.open} icon={ShieldAlert} />
          <StatCard label="Critical" value={stats.critical} icon={AlertTriangle} />
          <StatCard label="Public Docs" value={stats.publicDocs} icon={Globe} />
          <StatCard label="Unused Docs" value={stats.unused} icon={Clock} />
          <StatCard label="Table Data" value={stats.tableSensitive} icon={DatabaseZap} />
          <StatCard label="Page Content" value={stats.pageSensitive} icon={FileSearch} />
        </section>

        {/* Alerts Panel */}
        <section className="rounded-2xl bg-white/5 border border-white/10 backdrop-blur-xl overflow-hidden shadow-xl">

          {/* Header */}
          <div className="flex justify-between items-center px-5 py-4 border-b border-white/10">
            <div className="flex gap-2 items-center">
              <h2 className="font-semibold text-white">Security Alerts</h2>
              {stats.open > 0 && (
                <span className="text-xs px-2 py-0.5 rounded bg-red-500/20 text-red-400">
                  {stats.open} open
                </span>
              )}
            </div>

            <button
              onClick={refetch}
              className="p-2 rounded-lg hover:bg-white/10 transition"
            >
              <RotateCcw size={16} />
            </button>
          </div>

          {/* Filters */}
          <FilterBar filters={filters} onChange={setFilters} />

          {/* Table */}
          <div className="overflow-x-auto">
            {loading ? (
              <div className="flex justify-center py-20 text-zinc-400">
                <Loader2 className="animate-spin mr-2" />
                Loading...
              </div>
            ) : error ? (
              <div className="text-center py-20 text-red-400">
                Failed to load alerts
              </div>
            ) : visible.length === 0 ? (
              <div className="text-center py-20 text-zinc-400">
                No alerts found
              </div>
            ) : (
              <table className="w-full text-sm mt-4">
                <thead className="text-zinc-400 text-xs uppercase">
                  <tr>
                    <th></th>
                    <th>Type</th>
                    <th>Severity</th>
                    <th>Description</th>
                    <th>Detected</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>

                <tbody>
                  {visible.map((alert) => (
                    <AlertRow
                      key={alert.id}
                      alert={alert}
                      onRemediate={setRemediateTarget}
                      onDismiss={dismissAlert}
                    />
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Footer */}
          <div className="px-5 py-3 border-t border-white/10 text-xs text-zinc-500 flex justify-between">
            <span>
              Showing {visible.length} of {alerts.length}
            </span>
            <span>Auto-refresh: 30s</span>
          </div>
        </section>
      </main>

      {/* Modal */}
      {remediateTarget && (
        <RemediationModal
          alert={remediateTarget}
          onClose={() => setRemediateTarget(null)}
          onSuccess={refetch}
        />
      )}
    </div>
  );
}
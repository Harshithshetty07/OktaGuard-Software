import { useState } from "react";
import AlertRow from "./AlertRow";
import RemediationModal from "./RemediationModal";
import { remediationApi, alertsApi } from "../api";

export default function AlertsTable({ alerts, onRefresh }) {
  const [selectedAlert, setSelectedAlert] = useState(null);
  const [loading, setLoading] = useState(false);

  const handleRemediate = (alert) => {
    // Open the modal instead of directly calling the API
    setSelectedAlert(alert);
  };

  const handleDismiss = async (alertId) => {
    try {
      setLoading(true);
      await alertsApi.dismiss(alertId);
      onRefresh();
    } catch (err) {
      console.error("Failed to dismiss alert:", err);
    } finally {
      setLoading(false);
    }
  };

  const handleRemediationSuccess = () => {
    setSelectedAlert(null);
    setLoading(false);
    onRefresh();
  };

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-white/[0.04]">
              <th className="pl-5 pr-2 py-3 text-left text-xs font-medium text-zinc-400">Icon</th>
              <th className="px-3 py-3 text-left text-xs font-medium text-zinc-400">Type</th>
              <th className="px-3 py-3 text-left text-xs font-medium text-zinc-400">Severity</th>
              <th className="px-3 py-3 text-left text-xs font-medium text-zinc-400">Description</th>
              <th className="px-3 py-3 text-left text-xs font-medium text-zinc-400">Detected</th>
              <th className="px-3 py-3 text-left text-xs font-medium text-zinc-400">Status</th>
              <th className="px-3 pr-5 py-3 text-left text-xs font-medium text-zinc-400">Actions</th>
            </tr>
          </thead>
          <tbody>
            {alerts.map((alert) => (
              <AlertRow
                key={alert.id}
                alert={alert}
                onRemediate={handleRemediate}
                onDismiss={handleDismiss}
              />
            ))}
          </tbody>
        </table>
      </div>

      {/* Remediation Modal */}
      {selectedAlert && (
        <RemediationModal
          alert={selectedAlert}
          onClose={() => setSelectedAlert(null)}
          onSuccess={handleRemediationSuccess}
        />
      )}
    </>
  );
}
import { useState } from "react";
import { X, Trash2, EyeOff, RowsIcon, ShieldCheck, Lock } from "lucide-react";
import { remediationApi } from "../services/api";
import { useToast } from "./Toast";

const ACTIONS = {
  sensitive_table: [
    {
      id: "encrypt_column",
      label: "Encrypt Column",
      description: "Replace sensitive data with ### in Coda. Data is encrypted and stored securely.",
      icon: Lock,
      danger: false,
    },
    {
      id: "delete_rows",
      label: "Delete Sensitive Rows",
      description: "Delete only the rows containing sensitive data.",
      icon: RowsIcon,
      danger: true,
    },
    {
      id: "delete_table",
      label: "Delete Table",
      description: "Permanently delete the entire table.",
      icon: Trash2,
      danger: true,
    },
  ],
  sensitive_rows: [
    {
      id: "encrypt_column",
      label: "Encrypt Sensitive Data",
      description: "Replace sensitive data with ### in Coda.",
      icon: Lock,
      danger: false,
    },
    {
      id: "delete_rows",
      label: "Delete Sensitive Rows",
      description: "Delete the rows containing sensitive data.",
      icon: RowsIcon,
      danger: true,
    },
  ],
  sensitive_page: [
    {
      id: "encrypt_column",
      label: "Encrypt Page Content",
      description: "Encrypt sensitive content on this page.",
      icon: Lock,
      danger: false,
    },
    {
      id: "delete_doc",
      label: "Delete Document",
      description: "Permanently delete this document.",
      icon: Trash2,
      danger: true,
    },
  ],
  public_doc: [
    {
      id: "unpublish_doc",
      label: "Unpublish Document",
      description: "Remove public sharing — make document private.",
      icon: EyeOff,
      danger: false,
    },
    {
      id: "delete_doc",
      label: "Delete Document",
      description: "Permanently delete this public document.",
      icon: Trash2,
      danger: true,
    },
  ],
  external_users: [
    {
      id: "remove_external",
      label: "Remove External Users",
      description: "Remove all external user access.",
      icon: ShieldCheck,
      danger: false,
    },
  ],
  unused_doc: [
    {
      id: "delete_doc",
      label: "Delete Document",
      description: "Permanently delete this unused document.",
      icon: Trash2,
      danger: true,
    },
  ],
};

export default function RemediationModal({ alert, onClose, onSuccess }) {
  const { show } = useToast();
  const [loading, setLoading] = useState(null);
  const [error, setError] = useState(null);

  // FIX: guard must come BEFORE any access to alert.meta — otherwise crashes when alert is null
  if (!alert) return null;

  const actions = ACTIONS[alert.type] || [];
  const columnName = alert.meta?.columnName || "";
  const affectedRows = alert.meta?.affectedRows || [];

  async function handleAction(action) {
    setLoading(action.id);
    setError(null);
    try {
      await remediationApi.execute(alert.id, action.id);
      show(`✓ ${action.label} completed successfully`, "success");
      onSuccess?.();
      onClose();
    } catch (err) {
      const errorMsg = err.message || "Unknown error";
      setError(errorMsg);
      show(`✗ ${action.label} failed: ${errorMsg}`, "error");
    } finally {
      setLoading(null);
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />

      <div className="relative w-full max-w-md rounded-2xl border border-white/[0.08] bg-zinc-900/95 shadow-2xl backdrop-blur-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-white/[0.06]">
          <div className="flex items-center gap-3">
            <span className="p-2 rounded-lg bg-emerald-500/10 ring-1 ring-emerald-500/25">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white">Remediation Actions</h2>
              <p className="text-xs text-zinc-500 mt-0.5 truncate max-w-[240px]">
                {alert.documentName || alert.documentId || "Unknown document"}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Alert details */}
        <div className="px-6 py-4 border-b border-white/[0.06]">
          <p className="text-xs text-zinc-400 leading-relaxed">{alert.description}</p>

          {/* Column Info */}
          {columnName && (
            <div className="mt-3 inline-block px-2.5 py-1.5 bg-blue-500/10 border border-blue-500/25 rounded-lg text-xs text-blue-400">
              <span className="font-semibold">Column:</span>
              <span className="font-mono ml-1">{columnName}</span>
            </div>
          )}

          {/* Affected rows count */}
          {affectedRows.length > 0 && (
            <div className="mt-2 inline-block ml-2 px-2.5 py-1.5 bg-orange-500/10 border border-orange-500/25 rounded-lg text-xs text-orange-400">
              <span className="font-semibold">Affected:</span>
              <span className="ml-1">{affectedRows.length} row(s)</span>
            </div>
          )}

          {/* Preview: Before and After */}
          {affectedRows.length > 0 && (
            <div className="mt-3 rounded-lg bg-white/[0.03] border border-white/[0.06] p-3 max-h-48 overflow-y-auto">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-600 mb-2">
                Preview (Before → After)
              </p>
              <div className="space-y-2">
                {affectedRows.slice(0, 5).map((row) => (
                  <div key={row.rowId} className="text-xs">
                    <div className="text-zinc-600 mb-1">{row.rowName || row.rowId}</div>
                    <div className="flex gap-2 items-center">
                      {/* FIX: guard against row.value being undefined/null before calling .length */}
                      <span className="text-red-400 font-mono flex-1 truncate">
                        {String(row.value ?? "").substring(0, 30)}
                        {String(row.value ?? "").length > 30 ? "..." : ""}
                      </span>
                      <span className="text-zinc-600">→</span>
                      <span className="text-emerald-400 font-mono font-bold text-lg">###</span>
                    </div>
                  </div>
                ))}
                {affectedRows.length > 5 && (
                  <div className="text-xs text-zinc-600 italic">
                    +{affectedRows.length - 5} more row(s)
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Patterns detected */}
          {alert.meta?.patternsSummary?.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1">
              {alert.meta.patternsSummary.map((pattern) => (
                <span
                  key={pattern}
                  className="inline-block px-2 py-1 bg-red-500/10 border border-red-500/25 rounded text-[10px] text-red-400 font-mono"
                >
                  {pattern}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Error message */}
        {error && (
          <div className="mx-6 mt-4 p-3 rounded-lg bg-red-500/10 border border-red-500/25">
            <p className="text-xs text-red-400">{error}</p>
          </div>
        )}

        {/* Actions */}
        <div className="px-6 py-4 space-y-2">
          {actions.length === 0 ? (
            <div className="text-center py-6">
              <p className="text-sm text-zinc-500">
                No remediation available for this alert type.
              </p>
            </div>
          ) : (
            actions.map((action) => {
              const Icon = action.icon;
              const isLoading = loading === action.id;
              return (
                <button
                  key={action.id}
                  onClick={() => handleAction(action)}
                  disabled={!!loading}
                  className={`w-full flex items-start gap-3 p-3 rounded-xl border text-left transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
                    action.danger
                      ? "border-red-500/20 bg-red-500/5 hover:bg-red-500/10 hover:border-red-500/40"
                      : "border-emerald-500/20 bg-emerald-500/5 hover:bg-emerald-500/10 hover:border-emerald-500/40"
                  }`}
                >
                  <span
                    className={`mt-0.5 p-1.5 rounded-md ring-1 shrink-0 ${
                      action.danger
                        ? "bg-red-500/10 text-red-400 ring-red-500/25"
                        : "bg-emerald-500/10 text-emerald-400 ring-emerald-500/25"
                    }`}
                  >
                    {isLoading ? (
                      <span className="w-3.5 h-3.5 block border-2 border-current border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <Icon className="w-3.5 h-3.5" />
                    )}
                  </span>
                  <div className="flex-1">
                    <p
                      className={`text-sm font-semibold ${
                        action.danger ? "text-red-400" : "text-emerald-400"
                      }`}
                    >
                      {action.label}
                    </p>
                    <p className="text-xs text-zinc-500 mt-0.5">{action.description}</p>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-6 pb-5">
          <button
            onClick={onClose}
            disabled={!!loading}
            className="w-full py-2.5 rounded-xl border border-white/[0.08] text-sm font-medium text-zinc-400 hover:text-white hover:bg-white/[0.05] transition-colors disabled:opacity-50"
          >
            {loading ? "Processing..." : "Cancel"}
          </button>
        </div>
      </div>
    </div>
  );
}
import { ShieldAlert, ExternalLink, Wrench, CheckCheck } from "lucide-react";
import SeverityBadge from "./SeverityBadge";
import TypeBadge from "./TypeBadge";

function timeAgo(dateStr) {
  if (!dateStr) return "—";
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}


function getResourceLabel(alert) {
  switch (alert.type) {
    case "sensitive_table":
      return alert.meta?.tableName || alert.resourceName || null;
    case "sensitive_page":
      return alert.meta?.pageName || alert.resourceName || null;
    default:
      return alert.documentName || alert.docName || alert.resourceName || null;
  }
}

export default function AlertRow({ alert, onRemediate, onDismiss }) {
  const isDismissed = alert.status === "dismissed" || alert.status === "resolved";
  const resourceLabel = getResourceLabel(alert);
  const docLabel = alert.documentName || alert.docName || alert.documentId || null;

  return (
    <tr
      className={`group border-b border-white/[0.04] hover:bg-white/[0.025] transition-colors ${
        isDismissed ? "opacity-40" : ""
      }`}
    >
      {/* Icon */}
      <td className="pl-5 pr-2 py-4 w-8">
        <ShieldAlert className="w-4 h-4 text-zinc-600 group-hover:text-zinc-400 transition-colors" />
      </td>

      {/* Type */}
      <td className="px-3 py-4">
        <TypeBadge type={alert.type} />
      </td>

      {/* Severity */}
      <td className="px-3 py-4">
        <SeverityBadge severity={alert.severity} />
      </td>

      {/* Description — resource name as bold title, description below */}
      <td className="px-3 py-4 max-w-xs">
        {/* Resource / table / page name — bold, prominent */}
        {/* {resourceLabel && (
          <p className="text-sm font-semibold text-white leading-snug truncate max-w-[220px]">
            {resourceLabel}
          </p>
        )} */}

 {/* Document name in small mono text below */}
        {docLabel && resourceLabel !== docLabel && (
          <p className="text-base text-zinc-200 mt-0.5 font-bold truncate max-w-[250px]">
            {docLabel}
          </p>
        )}

        {/* Actual description text */}
        <p className={`text-[13px] text-zinc-400 leading-snug font-medium line-clamp-2 ${resourceLabel ? "mt-0.5" : ""}`}>
          {alert.description}
        </p>

       
      </td>

      {/* Detected */}
      <td className="px-3 py-4 text-xs text-zinc-500 tabular-nums whitespace-nowrap">
        {timeAgo(alert.detectedAt || alert.createdAt)}
      </td>

      {/* Status */}
      <td className="px-3 py-4">
        {isDismissed ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-500">
            <CheckCheck className="w-3 h-3" />
            Resolved
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-500">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
            Open
          </span>
        )}
      </td>

      {/* Actions */}
      <td className="px-3 pr-5 py-4">
        {!isDismissed && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => onRemediate(alert)}
              title="Remediate"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/25 text-xs font-medium hover:bg-emerald-500/20 transition-colors"
            >
              <Wrench className="w-3 h-3" />
              Fix
            </button>
            <button
              onClick={() => onDismiss(alert.id)}
              title="Dismiss alert"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-700/50 text-zinc-400 border border-white/[0.06] text-xs font-medium hover:bg-zinc-700 transition-colors"
            >
              Dismiss
            </button>
            {alert.documentUrl && (
              <a
                href={alert.documentUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Open in Coda"
                className="p-1.5 rounded-lg text-zinc-600 hover:text-zinc-300 hover:bg-white/[0.06] transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        )}
      </td>
    </tr>
  );
}
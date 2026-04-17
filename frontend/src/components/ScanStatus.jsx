import { RefreshCw, Loader2, CheckCircle2, AlertTriangle } from "lucide-react";

export default function ScanStatus({ status, lastScan, onTrigger, triggering }) {
  function formatDate(d) {
    if (!d) return "Never";
    const date = new Date(d);
    return date.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  const isRunning = status === "running" || triggering;

  return (
    <div className="flex items-center gap-3">
      {/* Status pill */}
      <div
        className={`hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium ${
          isRunning
            ? "bg-sky-500/10 border-sky-500/25 text-sky-400"
            : status === "error"
            ? "bg-red-500/10 border-red-500/25 text-red-400"
            : "bg-emerald-500/10 border-emerald-500/25 text-emerald-400"
        }`}
      >
        {isRunning ? (
          <Loader2 className="w-3 h-3 animate-spin" />
        ) : status === "error" ? (
          <AlertTriangle className="w-3 h-3" />
        ) : (
          <CheckCircle2 className="w-3 h-3" />
        )}
        {isRunning ? "Scanning…" : status === "error" ? "Scan failed" : "Idle"}
      </div>

      {/* Last scan time */}
      <span className="hidden lg:block text-[11px] text-zinc-600">
        Last scan: {formatDate(lastScan)}
      </span>

      {/* Trigger button */}
      <button
        onClick={onTrigger}
        disabled={isRunning}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all
          ${
            isRunning
              ? "opacity-50 cursor-not-allowed border-zinc-700 text-zinc-500"
              : "border-zinc-700 text-zinc-300 hover:border-zinc-500 hover:text-white hover:bg-white/[0.05]"
          }`}
      >
        <RefreshCw className={`w-3 h-3 ${isRunning ? "animate-spin" : ""}`} />
        Scan now
      </button>
    </div>
  );
}
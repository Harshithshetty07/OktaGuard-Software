export default function SeverityBadge({ severity }) {
  const map = {
    critical: "bg-red-500/15 text-red-400 ring-red-500/30",
    high: "bg-orange-500/15 text-orange-400 ring-orange-500/30",
    medium: "bg-amber-500/15 text-amber-400 ring-amber-500/30",
    low: "bg-sky-500/15 text-sky-400 ring-sky-500/30",
    info: "bg-zinc-500/15 text-zinc-400 ring-zinc-500/30",
  };

  const cls = map[severity?.toLowerCase()] || map.info;
  const label = severity ? severity.charAt(0).toUpperCase() + severity.slice(1).toLowerCase() : "Info";

  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ring-1 ${cls}`}>
      {label}
    </span>
  );
}
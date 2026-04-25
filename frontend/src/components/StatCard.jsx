export default function StatCard({ label, value, icon: Icon, accent = "sky", trend }) {
  const accentMap = {
    sky: "text-sky-400 bg-sky-400/10 ring-sky-400/20",
    red: "text-red-400 bg-red-400/10 ring-red-400/20",
    amber: "text-amber-400 bg-amber-400/10 ring-amber-400/20",
    emerald: "text-emerald-400 bg-emerald-400/10 ring-emerald-400/20",
    violet: "text-violet-400 bg-violet-400/10 ring-violet-400/20",
  };

  const cls = accentMap[accent] || accentMap.sky;

  return (
    <div className="relative overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.03] p-5 hover:bg-white/[0.05] transition-colors">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-zinc-300 mb-1">
            {label}
          </p>
          <p className="text-3xl font-black text-white tabular-nums">{value ?? "—"}</p>
          {trend && (
            <p className="mt-1 text-xs text-zinc-500">{trend}</p>
          )}
        </div>
        <span className={`p-2.5 rounded-lg ring-1 ${cls}`}>
          <Icon className="w-4 h-4" />
        </span>
      </div>
      {/* Subtle glow */}
      <div className={`absolute -bottom-6 -right-6 w-24 h-24 rounded-full blur-2xl opacity-20 ${cls.split(" ")[1]}`} />
    </div>
  );
}
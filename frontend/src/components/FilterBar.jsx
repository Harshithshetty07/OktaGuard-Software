import { Search, SlidersHorizontal } from "lucide-react";

const TYPES = [
  { value: "", label: "All Types" },
  { value: "unused_document", label: "Unused Doc" },
  { value: "public_document", label: "Public Share" },
  { value: "sensitive_table_data", label: "Table Data" },
  { value: "sensitive_page_content", label: "Page Content" },
];

const SEVERITIES = [
  { value: "", label: "All Severities" },
  { value: "critical", label: "Critical" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

const STATUSES = [
  { value: "open", label: "Open" },
  { value: "dismissed", label: "Dismissed" },
  { value: "", label: "All" },
];

export default function FilterBar({ filters, onChange }) {
  function set(key, val) {
    onChange({ ...filters, [key]: val });
  }

  return (
    <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-b border-white/[0.06]">
      {/* Search */}
      <div className="relative flex-1 min-w-48">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-600" />
        <input
          type="text"
          placeholder="Search alerts…"
          value={filters.search || ""}
          onChange={(e) => set("search", e.target.value)}
          className="w-full bg-white/[0.04] border border-white/[0.08] rounded-lg pl-9 pr-3 py-1.5 text-sm text-zinc-300 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500 transition-colors"
        />
      </div>

      <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-600 ml-1" />

      {/* Type filter */}
      <select
        value={filters.type || ""}
        onChange={(e) => set("type", e.target.value)}
        className="bg-white/[0.04] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-zinc-400 focus:outline-none focus:border-zinc-500 transition-colors cursor-pointer"
      >
        {TYPES.map((t) => (
          <option key={t.value} value={t.value} className="bg-zinc-900">
            {t.label}
          </option>
        ))}
      </select>

      {/* Severity filter */}
      <select
        value={filters.severity || ""}
        onChange={(e) => set("severity", e.target.value)}
        className="bg-white/[0.04] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-zinc-400 focus:outline-none focus:border-zinc-500 transition-colors cursor-pointer"
      >
        {SEVERITIES.map((s) => (
          <option key={s.value} value={s.value} className="bg-zinc-900">
            {s.label}
          </option>
        ))}
      </select>

      {/* Status tabs */}
      <div className="flex rounded-lg border border-white/[0.08] overflow-hidden">
        {STATUSES.map((s) => (
          <button
            key={s.value}
            onClick={() => set("status", s.value)}
            className={`px-3 py-1.5 text-xs font-medium transition-colors ${
              filters.status === s.value
                ? "bg-white/[0.08] text-white"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>
    </div>
  );
}
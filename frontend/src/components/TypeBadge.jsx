import {
  Clock,
  Globe,
  DatabaseZap,
  FileSearch,
} from "lucide-react";

const TYPE_META = {
  unused_document: {
    label: "Unused Doc",
    icon: Clock,
    cls: "bg-violet-500/10 text-violet-400 ring-violet-500/25",
  },
  public_document: {
    label: "Public Share",
    icon: Globe,
    cls: "bg-red-500/10 text-red-400 ring-red-500/25",
  },
  sensitive_table_data: {
    label: "Table Data",
    icon: DatabaseZap,
    cls: "bg-amber-500/10 text-amber-400 ring-amber-500/25",
  },
  sensitive_page_content: {
    label: "Page Content",
    icon: FileSearch,
    cls: "bg-orange-500/10 text-orange-400 ring-orange-500/25",
  },
};

export default function TypeBadge({ type }) {
  const meta = TYPE_META[type] || {
    label: type || "Unknown",
    icon: FileSearch,
    cls: "bg-zinc-500/10 text-zinc-400 ring-zinc-500/25",
  };
  const Icon = meta.icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wider ring-1 ${meta.cls}`}
    >
      <Icon className="w-3 h-3" />
      {meta.label}
    </span>
  );
}
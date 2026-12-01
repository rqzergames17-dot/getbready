import type { ReactNode } from "react";
import { MARKETPLACES, isMarketplaceId } from "@/lib/marketplaces/registry";

const STATUS_STYLES: Record<string, string> = {
  draft: "bg-stone-200 text-stone-700 dark:bg-stone-700 dark:text-stone-200",
  active: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300",
  crosslisted: "bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-300",
  sold: "bg-crust-100 text-crust-800 dark:bg-crust-900/50 dark:text-crust-200",
  needs_review: "bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300",
  pending: "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300",
  delisted: "bg-stone-200 text-stone-600 dark:bg-stone-700 dark:text-stone-300",
  error: "bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300",
  needs_action: "bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300",
  shipped: "bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-300",
  delivered: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300",
};

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  active: "Active",
  crosslisted: "Crosslisted",
  sold: "Sold",
  needs_review: "Needs Review",
  pending: "Pending",
  delisted: "Delisted",
  error: "Error",
  needs_action: "Needs action",
  shipped: "Shipped",
  delivered: "Delivered",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLES[status] ?? STATUS_STYLES.draft}`}>
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

export function MarketDot({ id, label = false }: { id: string; label?: boolean }) {
  const m = isMarketplaceId(id) ? MARKETPLACES[id] : null;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium">
      <span className="inline-block h-2.5 w-2.5 rounded-full ring-1 ring-black/10" style={{ background: m?.color ?? "#999" }} />
      {label && (m?.name ?? id)}
    </span>
  );
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="muted mt-0.5 text-sm">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "bad" }) {
  return (
    <div className="card p-4">
      <div className="muted text-xs font-semibold uppercase tracking-wide">{label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${tone === "good" ? "text-emerald-600" : tone === "bad" ? "text-red-600" : ""}`}>{value}</div>
      {sub && <div className="muted mt-0.5 text-xs">{sub}</div>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center gap-2 px-6 py-10 text-center">
      <div className="text-lg font-semibold">{title}</div>
      {children && <div className="muted text-sm">{children}</div>}
    </div>
  );
}

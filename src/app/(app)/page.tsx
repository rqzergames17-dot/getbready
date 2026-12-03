import Link from "next/link";
import { inArray } from "drizzle-orm";
import { AlertTriangle, Camera, Puzzle } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { dashboard } from "@/lib/services/stats";
import { formatCents, netProfitCents } from "@/lib/money";
import { marketplaceName } from "@/lib/marketplaces/registry";
import { MarketDot, Stat, StatusBadge } from "@/components/ui";
import { ShipButton } from "@/components/ship-button";

export default async function Dashboard() {
  const user = await requireUser();
  const d = await dashboard(user.id);
  const itemIds = [...new Set([...d.recent, ...d.pending].map((s) => s.itemId).filter((x): x is string => !!x))];
  const items = itemIds.length ? await db.select().from(schema.inventoryItems).where(inArray(schema.inventoryItems.id, itemIds)) : [];
  const title = (id: string | null) => items.find((i) => i.id === id)?.title || "Unmatched sale";
  const live = (d.counts.active ?? 0) + (d.counts.crosslisted ?? 0);
  const greeting = new Date().getHours() < 12 ? "Morning" : new Date().getHours() < 18 ? "Afternoon" : "Evening";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-end justify-between">
        <div>
          <p className="muted text-sm">{greeting}{user.name ? `, ${user.name.split(" ")[0]}` : ""}</p>
          <h1 className="text-2xl font-bold tracking-tight">Let&apos;s get this bread</h1>
        </div>
        <Link href="/new" className="btn btn-primary hidden md:inline-flex">
          <Camera size={18} /> Snap &amp; list
        </Link>
      </div>

      {d.toRemove.length > 0 && (
        <section className="rounded-2xl border-2 border-red-500 bg-red-50 p-4 text-red-950 dark:bg-red-950/40 dark:text-red-100">
          <div className="mb-2 flex items-center gap-2">
            <AlertTriangle className="shrink-0 text-red-600" size={22} />
            <h2 className="font-bold">Sold — remove these listings now so nobody else buys them</h2>
          </div>
          <div className="flex flex-col gap-2">
            {d.toRemove.map((l) => (
              <Link
                key={`${l.itemId}-${l.marketplace}`}
                href={`/assist/${l.itemId}/${l.marketplace}`}
                className="flex min-h-[44px] items-center gap-3 rounded-xl bg-white/80 px-3 py-2 dark:bg-black/30"
              >
                <MarketDot id={l.marketplace} label />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{l.title}</span>
                <span className="shrink-0 text-sm font-semibold text-red-700 dark:text-red-300">Remove</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Today" value={formatCents(d.today.revenue)} sub={`${d.today.count} sale${d.today.count === 1 ? "" : "s"}`} />
        <Stat label="Today profit" value={formatCents(d.today.net)} tone={d.today.net >= 0 ? "good" : "bad"} />
        <Stat label="This month" value={formatCents(d.month.revenue)} sub={`${d.month.count} sales`} />
        <Stat label="Month profit" value={formatCents(d.month.net)} tone={d.month.net >= 0 ? "good" : "bad"} sub="after fees, shipping & cost" />
      </div>

      {(d.counts.needs_review ?? 0) > 0 && (
        <Link href="/inventory?status=needs_review" className="card flex items-center gap-3 border-red-300 p-4 dark:border-red-900">
          <AlertTriangle className="text-red-600" size={22} />
          <div className="flex-1">
            <div className="font-semibold">{d.counts.needs_review} item{d.counts.needs_review > 1 ? "s" : ""} need review</div>
            <div className="muted text-sm">Missing info, failed listings, or something to delist by hand.</div>
          </div>
        </Link>
      )}
      {d.extensionQueued > 0 && (
        <Link href="/extension" className="card flex items-center gap-3 p-4">
          <Puzzle className="text-crust-600" size={22} />
          <div className="flex-1">
            <div className="font-semibold">{d.extensionQueued} job{d.extensionQueued > 1 ? "s" : ""} waiting for the browser extension</div>
            <div className="muted text-sm">Open Chrome on your computer to post them to Poshmark, Mercari &amp; Depop.</div>
          </div>
        </Link>
      )}

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-bold">To ship ({d.pending.length})</h2>
        </div>
        {d.pending.length === 0 ? (
          <p className="muted text-sm">Nothing waiting to ship.</p>
        ) : (
          <div className="card divide-y divide-[var(--border)]">
            {d.pending.map((s) => (
              <div key={s.id} className="flex items-center gap-3 p-3">
                <MarketDot id={s.marketplace} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{title(s.itemId)}</div>
                  <div className="muted text-xs">
                    {marketplaceName(s.marketplace)} · {s.saleDate.toLocaleDateString()} · {formatCents(s.grossCents)}
                  </div>
                </div>
                <ShipButton saleId={s.id} status={s.shipStatus} />
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-bold">Recent sales</h2>
          <Link href="/sales" className="text-sm font-semibold text-crust-600">All sales</Link>
        </div>
        {d.recent.length === 0 ? (
          <p className="muted text-sm">No sales yet. List a few things and they&apos;ll show up here.</p>
        ) : (
          <div className="card divide-y divide-[var(--border)]">
            {d.recent.map((s) => {
              const net = netProfitCents(s);
              return (
                <Link key={s.id} href={s.itemId ? `/items/${s.itemId}` : "/sales"} className="flex items-center gap-3 p-3">
                  <MarketDot id={s.marketplace} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{title(s.itemId)}</div>
                    <div className="muted text-xs">{marketplaceName(s.marketplace)} · {s.saleDate.toLocaleDateString()}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-semibold tabular-nums">{formatCents(s.grossCents)}</div>
                    <div className={`text-xs tabular-nums ${net >= 0 ? "text-emerald-600" : "text-red-600"}`}>{formatCents(net, { sign: true })}</div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(["draft", "active", "crosslisted", "sold"] as const).map((s) => (
          <Link key={s} href={`/inventory?status=${s}`} className="card flex items-center justify-between p-3">
            <StatusBadge status={s} />
            <span className="text-lg font-bold tabular-nums">{d.counts[s] ?? 0}</span>
          </Link>
        ))}
      </section>
      <p className="muted text-center text-xs">{live} live listing{live === 1 ? "" : "s"}</p>
    </div>
  );
}

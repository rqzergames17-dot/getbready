import Link from "next/link";
import { and, desc, eq, inArray } from "drizzle-orm";
import { X } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { marketplaceName } from "@/lib/marketplaces/registry";
import { Empty, MarketDot, PageHeader, StatusBadge } from "@/components/ui";
import { cancelExtensionTaskAction } from "../actions";

export default async function ExtensionQueuePage() {
  const user = await requireUser();
  const tasks = await db
    .select()
    .from(schema.extensionTasks)
    .where(and(eq(schema.extensionTasks.userId, user.id), inArray(schema.extensionTasks.status, ["queued", "opened", "failed"])))
    .orderBy(desc(schema.extensionTasks.createdAt))
    .limit(200);
  const ids = [...new Set(tasks.map((t) => t.itemId))];
  const items = ids.length ? await db.select().from(schema.inventoryItems).where(inArray(schema.inventoryItems.id, ids)) : [];
  const [token] = await db.select().from(schema.apiTokens).where(eq(schema.apiTokens.userId, user.id)).limit(1);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Extension queue"
        subtitle="Jobs for Poshmark, Mercari & Depop. The GetBready extension in desktop Chrome picks these up, fills the form, and you hit List."
      />
      {!token && (
        <div className="card p-4 text-sm">
          The extension isn&apos;t paired yet. Go to <Link href="/settings#extension" className="font-semibold text-crust-600">Settings → Browser extension</Link> to set it up.
        </div>
      )}
      {tasks.length === 0 ? (
        <Empty title="Queue is empty">Crosslist to Poshmark, Mercari or Depop and the jobs land here.</Empty>
      ) : (
        <div className="card divide-y divide-[var(--border)]">
          {tasks.map((t) => {
            const item = items.find((i) => i.id === t.itemId);
            return (
              <div key={t.id} className="flex items-center gap-3 p-3">
                <MarketDot id={t.marketplace} />
                <div className="min-w-0 flex-1">
                  <Link href={`/items/${t.itemId}`} className="block truncate text-sm font-medium">{item?.title || item?.sku || "Item"}</Link>
                  <div className="muted text-xs">
                    {t.action === "list" ? "List on" : t.action === "delist" ? "Remove from" : "Relist on"} {marketplaceName(t.marketplace)} · {t.createdAt.toLocaleString()}
                    {t.error && <span className="text-red-600"> · {t.error}</span>}
                  </div>
                </div>
                <StatusBadge status={t.status === "queued" ? "pending" : t.status === "failed" ? "error" : "active"} />
                <form action={cancelExtensionTaskAction.bind(null, t.id)}>
                  <button className="btn btn-sm" aria-label="Cancel job"><X size={14} /></button>
                </form>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

import Link from "next/link";
import { and, desc, eq, ilike, inArray, or, type SQL } from "drizzle-orm";
import { Download, Plus } from "lucide-react";
import { db, schema } from "@/db";
import { ITEM_STATUSES } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { fileUrl } from "@/lib/storage";
import { ensureConnections } from "@/lib/services/connections";
import { MARKETPLACES, isMarketplaceId, marketplaceRank } from "@/lib/marketplaces/registry";
import { PageHeader } from "@/components/ui";
import { aiConfigured } from "@/lib/ai/listing";
import { InventoryView, type Row } from "./view";

const FILTERS = [{ id: "all", label: "All" }, ...ITEM_STATUSES.map((s) => ({ id: s, label: s === "needs_review" ? "Needs Review" : s[0].toUpperCase() + s.slice(1) }))];

export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const user = await requireUser();
  const { status = "all", q = "" } = await searchParams;
  const conds: SQL[] = [eq(schema.inventoryItems.userId, user.id)];
  if ((ITEM_STATUSES as readonly string[]).includes(status)) conds.push(eq(schema.inventoryItems.status, status as (typeof ITEM_STATUSES)[number]));
  if (q.trim()) {
    const like = `%${q.trim()}%`;
    conds.push(or(ilike(schema.inventoryItems.title, like), ilike(schema.inventoryItems.sku, like), ilike(schema.inventoryItems.brand, like), ilike(schema.inventoryItems.binLocation, like))!);
  }
  const items = await db.select().from(schema.inventoryItems).where(and(...conds)).orderBy(desc(schema.inventoryItems.createdAt)).limit(500);
  const ids = items.map((i) => i.id);
  const [photos, listings, conns] = await Promise.all([
    ids.length ? db.select().from(schema.itemPhotos).where(and(inArray(schema.itemPhotos.itemId, ids), eq(schema.itemPhotos.position, 0))) : [],
    ids.length ? db.select().from(schema.platformListings).where(inArray(schema.platformListings.itemId, ids)) : [],
    ensureConnections(user.id),
  ]);

  const rows: Row[] = items.map((i) => {
    const p = photos.find((x) => x.itemId === i.id);
    return {
      id: i.id,
      sku: i.sku,
      title: i.title,
      brand: i.brand,
      size: i.size,
      status: i.status,
      priceCents: i.priceCents,
      costCents: i.costCents,
      binLocation: i.binLocation,
      createdAt: i.createdAt.toISOString(),
      cover: p ? fileUrl(p.cleanedPath ?? p.path) : null,
      markets: listings.filter((l) => l.itemId === i.id && l.status === "active").map((l) => l.marketplace),
      problems: listings.filter((l) => l.itemId === i.id && (l.status === "error" || l.status === "needs_action")).length,
    };
  });

  const markets = conns
    .filter((c) => isMarketplaceId(c.marketplace) && MARKETPLACES[c.marketplace].listsItems)
    .sort((a, b) => marketplaceRank(a.marketplace) - marketplaceRank(b.marketplace))
    .map((c) => ({ id: c.marketplace, mode: c.mode }));

  return (
    <div>
      <PageHeader
        title="Inventory"
        subtitle={`${rows.length} item${rows.length === 1 ? "" : "s"}`}
        action={
          <div className="flex gap-2">
            <a className="btn btn-sm hidden sm:inline-flex" href="/api/export/inventory"><Download size={16} /> CSV</a>
            <Link className="btn btn-primary btn-sm" href="/new"><Plus size={16} /> New</Link>
          </div>
        }
      />
      <form className="mb-3">
        <input type="hidden" name="status" value={status} />
        <input name="q" defaultValue={q} className="input" placeholder="Search title, brand, SKU, bin…" />
      </form>
      <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
        {FILTERS.map((f) => (
          <Link
            key={f.id}
            href={`/inventory?status=${f.id}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
            className={`shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium ${status === f.id ? "border-crust-500 bg-crust-500 text-white" : "border-app"}`}
          >
            {f.label}
          </Link>
        ))}
      </div>
      <InventoryView rows={rows} markets={markets} aiReady={aiConfigured()} />
    </div>
  );
}

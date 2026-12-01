import { and, eq, inArray, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { estimateFeesCents, isMarketplaceId, MARKETPLACES, type MarketplaceId } from "@/lib/marketplaces";
import { formatCents } from "@/lib/money";
import { getConnection } from "./connections";
import { delistOne } from "./crosslist";
import { recomputeItemStatus } from "./items";
import { logActivity, notify } from "./notify";

export type RecordSaleInput = {
  userId: string;
  itemId: string | null;
  marketplace: string;
  grossCents: number;
  platformFeeCents?: number | null;
  shippingLabelCents?: number;
  otherFeesCents?: number;
  orderId?: string | null;
  buyer?: string | null;
  soldAt?: Date;
  source: "manual" | "email" | "api" | "mock";
  needsReview?: boolean;
  notes?: string;
};

export type RecordSaleResult = {
  saleId: string;
  duplicate: boolean;
  delisted: string[];
  needsManualDelist: string[];
  failed: string[];
};

/**
 * Record a sale and stop double-selling: every other live listing of the item
 * is ended (automatically through the API/demo adapters, or queued for the
 * extension / flagged for you when the marketplace has no API).
 */
export async function recordSale(input: RecordSaleInput): Promise<RecordSaleResult> {
  const { userId, itemId, marketplace } = input;

  if (input.orderId) {
    const [dupe] = await db
      .select()
      .from(schema.sales)
      .where(and(eq(schema.sales.userId, userId), eq(schema.sales.marketplace, marketplace), eq(schema.sales.orderId, input.orderId)));
    if (dupe) return { saleId: dupe.id, duplicate: true, delisted: [], needsManualDelist: [], failed: [] };
  }

  const [item] = itemId
    ? await db.select().from(schema.inventoryItems).where(and(eq(schema.inventoryItems.id, itemId), eq(schema.inventoryItems.userId, userId)))
    : [];

  const fee = input.platformFeeCents ?? (isMarketplaceId(marketplace) ? estimateFeesCents(marketplace, input.grossCents) : 0);

  const [sale] = await db
    .insert(schema.sales)
    .values({
      userId,
      itemId: item?.id ?? null,
      marketplace,
      saleDate: input.soldAt ?? new Date(),
      grossCents: input.grossCents,
      platformFeeCents: fee,
      shippingLabelCents: input.shippingLabelCents ?? 0,
      otherFeesCents: input.otherFeesCents ?? 0,
      costCents: item?.costCents ?? 0,
      orderId: input.orderId ?? null,
      buyer: input.buyer ?? null,
      source: input.source,
      needsReview: input.needsReview ?? !item,
      notes: input.notes ?? "",
    })
    .returning();

  const result: RecordSaleResult = { saleId: sale.id, duplicate: false, delisted: [], needsManualDelist: [], failed: [] };
  const where = isMarketplaceId(marketplace) ? MARKETPLACES[marketplace].name : marketplace;

  if (!item) {
    await notify(userId, {
      title: `New sale on ${where}: ${formatCents(input.grossCents)}`,
      body: "Couldn't match it to an item. Tap to review.",
      url: "/sales",
    });
    return result;
  }

  await db.update(schema.inventoryItems).set({ status: "sold", updatedAt: new Date() }).where(eq(schema.inventoryItems.id, item.id));
  await db
    .update(schema.platformListings)
    .set({ status: "sold", errors: [], updatedAt: new Date() })
    .where(and(eq(schema.platformListings.itemId, item.id), eq(schema.platformListings.marketplace, marketplace)));

  // Cancel queued "list" jobs: no point listing something that's gone.
  await db
    .update(schema.extensionTasks)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(and(eq(schema.extensionTasks.itemId, item.id), eq(schema.extensionTasks.action, "list"), inArray(schema.extensionTasks.status, ["queued", "opened"])));

  const others = await db
    .select()
    .from(schema.platformListings)
    .where(and(eq(schema.platformListings.itemId, item.id), ne(schema.platformListings.marketplace, marketplace)));

  for (const l of others) {
    if (!isMarketplaceId(l.marketplace)) continue;
    const m = l.marketplace as MarketplaceId;
    if (l.status === "pending" || l.status === "error" || (l.status === "needs_action" && !l.externalId)) {
      // Never went live: just close it out.
      await db.update(schema.platformListings).set({ status: "delisted", delistedAt: new Date(), errors: [] }).where(eq(schema.platformListings.id, l.id));
      continue;
    }
    if (l.status !== "active") continue;
    const conn = await getConnection(userId, m);
    if (conn.settings.autoDelist === false) {
      result.needsManualDelist.push(MARKETPLACES[m].name);
      await db
        .update(schema.platformListings)
        .set({ status: "needs_action", errors: [`Sold on ${where}: auto-delist is off, remove it manually`] })
        .where(eq(schema.platformListings.id, l.id));
      continue;
    }
    const r = await delistOne(userId, item.id, m, `Sold on ${where}, delisted`);
    if (r.ok && "manual" in r && r.manual) result.needsManualDelist.push(MARKETPLACES[m].name);
    else if (r.ok) result.delisted.push(MARKETPLACES[m].name);
    else result.failed.push(MARKETPLACES[m].name);
  }

  await recomputeItemStatus(item.id);
  await logActivity(userId, `Sold on ${where} for ${formatCents(input.grossCents)}`, { itemId: item.id, marketplace });

  const parts = [] as string[];
  if (result.delisted.length) parts.push(`Delisted from ${result.delisted.join(", ")}.`);
  if (result.needsManualDelist.length) parts.push(`Remove it from ${result.needsManualDelist.join(", ")} now!`);
  if (result.failed.length) parts.push(`Delist FAILED on ${result.failed.join(", ")}: check it.`);
  await notify(userId, {
    title: `Sold on ${where}: ${formatCents(input.grossCents)}`,
    body: `${item.title || item.sku}. ${parts.join(" ")}`.trim(),
    url: `/items/${item.id}`,
  });

  return result;
}

/** Undo a sale (refund/cancelled order). The item goes back to unsold. */
export async function deleteSale(userId: string, saleId: string) {
  const [sale] = await db.select().from(schema.sales).where(and(eq(schema.sales.id, saleId), eq(schema.sales.userId, userId)));
  if (!sale) return;
  await db.delete(schema.sales).where(eq(schema.sales.id, sale.id));
  if (sale.itemId) {
    await db.update(schema.inventoryItems).set({ status: "draft" }).where(eq(schema.inventoryItems.id, sale.itemId));
    await db
      .update(schema.platformListings)
      .set({ status: "delisted" })
      .where(and(eq(schema.platformListings.itemId, sale.itemId), eq(schema.platformListings.status, "sold")));
    await recomputeItemStatus(sale.itemId);
  }
}

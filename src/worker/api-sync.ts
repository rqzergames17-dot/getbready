import { and, eq, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { getAdapter, isMarketplaceId } from "@/lib/marketplaces";
import { recordSale } from "@/lib/services/sales";
import { logActivity } from "@/lib/services/notify";

/** Pull new orders from marketplaces with a real API (eBay, Shopify) and record them. */
export async function syncApiSales() {
  const conns = await db
    .select()
    .from(schema.marketplaceConnections)
    .where(and(eq(schema.marketplaceConnections.mode, "api"), eq(schema.marketplaceConnections.status, "connected")));
  for (const conn of conns) {
    if (!isMarketplaceId(conn.marketplace)) continue;
    const adapter = getAdapter(conn.marketplace, "api");
    if (!adapter.fetchSales) continue;
    const since = conn.lastSyncAt ? new Date(conn.lastSyncAt.getTime() - 3_600_000) : new Date(Date.now() - 2 * 86_400_000);
    try {
      const sales = await adapter.fetchSales({ userId: conn.userId, connection: conn }, since);
      for (const s of sales) {
        // eBay externalId is "offerId|listingId"; match on either part, or on SKU.
        const conds = [];
        if (s.externalListingId) {
          conds.push(eq(schema.platformListings.externalId, s.externalListingId));
        }
        const listings = await db
          .select()
          .from(schema.platformListings)
          .where(and(eq(schema.platformListings.userId, conn.userId), eq(schema.platformListings.marketplace, conn.marketplace), conds.length ? or(...conds) : undefined));
        let itemId: string | null = listings[0]?.itemId ?? null;
        if (!itemId && s.externalListingId) {
          const all = await db
            .select()
            .from(schema.platformListings)
            .where(and(eq(schema.platformListings.userId, conn.userId), eq(schema.platformListings.marketplace, conn.marketplace)));
          itemId = all.find((l) => l.externalId?.split("|").includes(s.externalListingId!))?.itemId ?? null;
        }
        if (!itemId && s.sku) {
          const [item] = await db
            .select()
            .from(schema.inventoryItems)
            .where(and(eq(schema.inventoryItems.userId, conn.userId), eq(schema.inventoryItems.sku, s.sku)));
          itemId = item?.id ?? null;
        }
        await recordSale({
          userId: conn.userId,
          itemId,
          marketplace: conn.marketplace,
          grossCents: s.grossCents,
          platformFeeCents: s.feesCents,
          orderId: s.orderId,
          buyer: s.buyer,
          soldAt: s.soldAt,
          source: "api",
        });
      }
      await db.update(schema.marketplaceConnections).set({ lastSyncAt: new Date() }).where(eq(schema.marketplaceConnections.id, conn.id));
    } catch (err) {
      await logActivity(conn.userId, `Order sync failed for ${conn.marketplace}: ${(err as Error).message}`, { marketplace: conn.marketplace, level: "error" });
    }
  }
}

import { NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { withUser } from "@/lib/api";
import { buildDraft, isMarketplaceId, MARKETPLACES } from "@/lib/marketplaces";
import { getConnection } from "@/lib/services/connections";
import { signedFileUrl } from "@/lib/signed-url";

// The browser extension polls this for work.
export const GET = withUser(async (req, user) => {
  const origin = new URL(req.url).origin;
  const tasks = await db
    .select()
    .from(schema.extensionTasks)
    .where(and(eq(schema.extensionTasks.userId, user.id), inArray(schema.extensionTasks.status, ["queued", "opened"])))
    .orderBy(schema.extensionTasks.createdAt)
    .limit(50);
  const out = [];
  for (const t of tasks) {
    if (!isMarketplaceId(t.marketplace)) continue;
    const [item] = await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, t.itemId));
    if (!item) continue;
    const photos = await db.select().from(schema.itemPhotos).where(eq(schema.itemPhotos.itemId, t.itemId));
    const conn = await getConnection(user.id, t.marketplace);
    const d = buildDraft(t.marketplace, item, photos, conn.settings);
    const [listing] = await db
      .select()
      .from(schema.platformListings)
      .where(and(eq(schema.platformListings.itemId, t.itemId), eq(schema.platformListings.marketplace, t.marketplace)));
    out.push({
      id: t.id,
      action: t.action,
      status: t.status,
      marketplace: t.marketplace,
      marketplaceName: MARKETPLACES[t.marketplace].name,
      newListingUrl: MARKETPLACES[t.marketplace].newListingUrl,
      listingUrl: t.externalUrl ?? listing?.url ?? null,
      itemUrl: `${origin}/items/${t.itemId}`,
      listing: {
        sku: d.sku,
        title: d.title,
        description: d.description,
        price: (d.priceCents / 100).toFixed(2),
        brand: d.brand,
        size: d.size,
        category: d.category,
        condition: d.condition,
        color: d.color,
        material: d.material,
        tags: d.tags,
        photos: d.photoKeys.map((k) => origin + signedFileUrl(k, 60 * 60 * 24, false)),
      },
    });
  }
  return NextResponse.json({ tasks: out });
});

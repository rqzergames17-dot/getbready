import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { buildDraft, isMarketplaceId, MARKETPLACES } from "@/lib/marketplaces";
import { getConnection } from "@/lib/services/connections";
import { fileUrl } from "@/lib/storage";
import { AssistHelper } from "./helper";

export default async function AssistPage({ params }: { params: Promise<{ itemId: string; market: string }> }) {
  const user = await requireUser();
  const { itemId, market } = await params;
  if (!isMarketplaceId(market)) notFound();
  const [item] = await db
    .select()
    .from(schema.inventoryItems)
    .where(and(eq(schema.inventoryItems.id, itemId), eq(schema.inventoryItems.userId, user.id)));
  if (!item) notFound();
  const photos = await db.select().from(schema.itemPhotos).where(eq(schema.itemPhotos.itemId, itemId));
  const conn = await getConnection(user.id, market);
  const draft = buildDraft(market, item, photos, conn.settings);
  const [listing] = await db
    .select()
    .from(schema.platformListings)
    .where(and(eq(schema.platformListings.itemId, itemId), eq(schema.platformListings.marketplace, market)));
  const removing = listing?.status === "needs_action" && listing.errors.some((e) => /remove it|delist/i.test(e));

  return (
    <AssistHelper
      itemId={itemId}
      market={market}
      marketName={MARKETPLACES[market].name}
      newListingUrl={MARKETPLACES[market].newListingUrl}
      listingUrl={listing?.url ?? null}
      removing={removing}
      fields={[
        ...(draft.title ? [{ label: "Title", value: draft.title }] : []),
        { label: "Description", value: draft.description, long: true },
        { label: "Price", value: (draft.priceCents / 100).toFixed(2) },
        { label: "Brand", value: draft.brand },
        { label: "Size", value: draft.size },
        { label: "Category (pick this)", value: draft.category },
        { label: "Condition (pick this)", value: draft.condition },
        { label: "Color", value: draft.color },
        { label: "Tags", value: draft.tags.join(", ") },
      ].filter((f) => f.value)}
      photos={draft.photoKeys.map((k) => fileUrl(k))}
    />
  );
}

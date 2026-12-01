import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import type { PlatformListing } from "@/db/schema";
import { buildDraft, getAdapter, isMarketplaceId, MARKETPLACES, MarketplaceError, validateFor, type MarketplaceId } from "@/lib/marketplaces";
import { connectionMode, getConnection } from "./connections";
import { ownedItems, recomputeItemStatus } from "./items";
import { logActivity } from "./notify";

export type CrosslistOutcome = {
  itemId: string;
  marketplace: MarketplaceId;
  result: "listed" | "queued_extension" | "assisted" | "needs_info" | "error" | "skipped";
  message?: string;
  errors?: string[];
};

async function upsertListing(
  userId: string,
  itemId: string,
  marketplace: MarketplaceId,
  values: Partial<typeof schema.platformListings.$inferInsert>,
): Promise<PlatformListing> {
  const [row] = await db
    .insert(schema.platformListings)
    .values({ userId, itemId, marketplace, ...values })
    .onConflictDoUpdate({
      target: [schema.platformListings.itemId, schema.platformListings.marketplace],
      set: { ...values, updatedAt: new Date() },
    })
    .returning();
  return row;
}

export async function crosslistOne(userId: string, itemId: string, marketplace: MarketplaceId): Promise<CrosslistOutcome> {
  const [item] = await ownedItems(userId, [itemId]);
  if (!item) return { itemId, marketplace, result: "error", message: "Item not found" };
  if (item.status === "sold") return { itemId, marketplace, result: "skipped", message: "Item already sold" };

  const [existing] = await db
    .select()
    .from(schema.platformListings)
    .where(and(eq(schema.platformListings.itemId, itemId), eq(schema.platformListings.marketplace, marketplace)));
  if (existing?.status === "active") return { itemId, marketplace, result: "skipped", message: "Already listed" };

  const conn = await getConnection(userId, marketplace);
  const mode = connectionMode(conn);
  const photos = await db.select().from(schema.itemPhotos).where(eq(schema.itemPhotos.itemId, itemId));
  const draft = buildDraft(marketplace, item, photos, conn.settings);
  const name = MARKETPLACES[marketplace].name;

  const errors = mode === "api" || mode === "mock" ? getAdapter(marketplace, mode).validate(draft) : validateFor(marketplace, draft);
  if (errors.length) {
    await upsertListing(userId, itemId, marketplace, { status: "needs_action", errors, priceCents: draft.priceCents || null });
    await recomputeItemStatus(itemId);
    return { itemId, marketplace, result: "needs_info", errors };
  }

  if (mode === "extension") {
    await upsertListing(userId, itemId, marketplace, { status: "pending", errors: [], priceCents: draft.priceCents });
    const [queued] = await db
      .select()
      .from(schema.extensionTasks)
      .where(
        and(
          eq(schema.extensionTasks.itemId, itemId),
          eq(schema.extensionTasks.marketplace, marketplace),
          eq(schema.extensionTasks.action, "list"),
          inArray(schema.extensionTasks.status, ["queued", "opened"]),
        ),
      );
    if (!queued) await db.insert(schema.extensionTasks).values({ userId, itemId, marketplace, action: "list" });
    await recomputeItemStatus(itemId);
    return { itemId, marketplace, result: "queued_extension", message: `Queued for the browser extension on ${name}` };
  }

  if (mode === "assisted") {
    await upsertListing(userId, itemId, marketplace, { status: "pending", errors: [], priceCents: draft.priceCents });
    await recomputeItemStatus(itemId);
    return { itemId, marketplace, result: "assisted", message: `Ready to paste into ${name}` };
  }

  if (mode === "api" && conn.status !== "connected") {
    const msg = `${name} is not connected. Connect it in Settings → Marketplaces.`;
    await upsertListing(userId, itemId, marketplace, { status: "error", errors: [msg] });
    await recomputeItemStatus(itemId);
    return { itemId, marketplace, result: "error", message: msg };
  }

  try {
    const res = await getAdapter(marketplace, mode).publish({ userId, connection: conn }, draft);
    await upsertListing(userId, itemId, marketplace, {
      status: "active",
      externalId: res.externalId,
      url: res.url,
      priceCents: draft.priceCents,
      errors: [],
      listedAt: new Date(),
      delistedAt: null,
    });
    await recomputeItemStatus(itemId);
    await logActivity(userId, `Listed on ${name}${mode === "mock" ? " (demo)" : ""}`, { itemId, marketplace });
    return { itemId, marketplace, result: "listed" };
  } catch (err) {
    const e = err instanceof MarketplaceError ? err : new MarketplaceError((err as Error).message);
    const errs = [e.message, ...e.fieldErrors];
    await upsertListing(userId, itemId, marketplace, { status: "error", errors: errs });
    await recomputeItemStatus(itemId);
    await logActivity(userId, `Listing on ${name} failed: ${errs.join("; ")}`, { itemId, marketplace, level: "error" });
    return { itemId, marketplace, result: "error", message: e.message, errors: e.fieldErrors };
  }
}

export async function crosslist(userId: string, itemIds: string[], marketplaces: string[]): Promise<CrosslistOutcome[]> {
  const markets = marketplaces.filter(isMarketplaceId);
  const out: CrosslistOutcome[] = [];
  // One item at a time (keeps marketplace rate limits happy), marketplaces in parallel.
  for (const itemId of itemIds) {
    out.push(...(await Promise.all(markets.map((m) => crosslistOne(userId, itemId, m)))));
  }
  return out;
}

/** Assisted / extension modes: the user (or extension) confirms the listing is live. */
export async function confirmListed(userId: string, itemId: string, marketplace: MarketplaceId, url: string | null) {
  const externalId = url ? url.split("/").filter(Boolean).pop() ?? null : null;
  await upsertListing(userId, itemId, marketplace, {
    status: "active",
    url: url || null,
    externalId,
    errors: [],
    listedAt: new Date(),
    delistedAt: null,
  });
  await recomputeItemStatus(itemId);
  await logActivity(userId, `Marked as listed on ${MARKETPLACES[marketplace].name}`, { itemId, marketplace });
}

/** Take a listing down on purpose (not because it sold). */
export async function delistOne(userId: string, itemId: string, marketplace: MarketplaceId, reason = "Delisted") {
  const [listing] = await db
    .select()
    .from(schema.platformListings)
    .where(
      and(
        eq(schema.platformListings.userId, userId),
        eq(schema.platformListings.itemId, itemId),
        eq(schema.platformListings.marketplace, marketplace),
      ),
    );
  if (!listing) return { ok: false, message: "Not listed there" };
  const conn = await getConnection(userId, marketplace);
  const mode = connectionMode(conn);
  const name = MARKETPLACES[marketplace].name;

  if (listing.status !== "active" || !listing.externalId || mode === "assisted" || mode === "extension") {
    if (listing.status === "active" && (mode === "extension" || mode === "assisted")) {
      if (mode === "extension") await db.insert(schema.extensionTasks).values({ userId, itemId, marketplace, action: "delist", externalUrl: listing.url });
      await db
        .update(schema.platformListings)
        .set({ status: "needs_action", errors: [`${reason}: remove it on ${name}`], updatedAt: new Date() })
        .where(eq(schema.platformListings.id, listing.id));
      await recomputeItemStatus(itemId);
      return { ok: true, manual: true, message: `Remove it on ${name}` };
    }
    await db.update(schema.platformListings).set({ status: "delisted", delistedAt: new Date(), errors: [] }).where(eq(schema.platformListings.id, listing.id));
    await recomputeItemStatus(itemId);
    return { ok: true };
  }

  try {
    await getAdapter(marketplace, mode).delist({ userId, connection: conn }, listing.externalId);
    await db
      .update(schema.platformListings)
      .set({ status: "delisted", delistedAt: new Date(), errors: [], updatedAt: new Date() })
      .where(eq(schema.platformListings.id, listing.id));
    await logActivity(userId, `${reason} on ${name}`, { itemId, marketplace });
    await recomputeItemStatus(itemId);
    return { ok: true };
  } catch (err) {
    const msg = `Could not delist on ${name}: ${(err as Error).message}`;
    await db
      .update(schema.platformListings)
      .set({ status: "needs_action", errors: [msg], updatedAt: new Date() })
      .where(eq(schema.platformListings.id, listing.id));
    await logActivity(userId, msg, { itemId, marketplace, level: "error" });
    await recomputeItemStatus(itemId);
    return { ok: false, message: msg };
  }
}

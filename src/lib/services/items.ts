import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ItemStatus } from "@/db/schema";

/**
 * Item status is derived from its listings:
 *  sold (any sale) > needs_review (any listing errored / needs action) >
 *  crosslisted (2+ live) > active (1 live) > draft
 */
export async function recomputeItemStatus(itemId: string): Promise<ItemStatus> {
  const [item] = await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, itemId));
  if (!item) return "draft";
  if (item.status === "sold") return "sold";
  const listings = await db.select().from(schema.platformListings).where(eq(schema.platformListings.itemId, itemId));
  const live = listings.filter((l) => l.status === "active").length;
  const problem = listings.some((l) => l.status === "error" || l.status === "needs_action");
  const status: ItemStatus = problem ? "needs_review" : live >= 2 ? "crosslisted" : live === 1 ? "active" : "draft";
  await db
    .update(schema.inventoryItems)
    .set({
      status,
      updatedAt: new Date(),
      ...(live > 0 && !item.listedAt ? { listedAt: new Date() } : {}),
    })
    .where(eq(schema.inventoryItems.id, itemId));
  return status;
}

/** Next SKU like "GB-0042". Stored on the user so numbers never repeat. */
export async function nextSku(userId: string): Promise<string> {
  return db.transaction(async (tx) => {
    const [user] = await tx.select().from(schema.users).where(eq(schema.users.id, userId)).for("update");
    const settings = user.settings ?? {};
    const n = settings.nextSkuNumber ?? 1;
    const prefix = settings.skuPrefix || "GB";
    await tx.update(schema.users).set({ settings: { ...settings, nextSkuNumber: n + 1 } }).where(eq(schema.users.id, userId));
    return `${prefix}-${String(n).padStart(4, "0")}`;
  });
}

export async function ownedItems(userId: string, ids: string[]) {
  if (!ids.length) return [];
  return db
    .select()
    .from(schema.inventoryItems)
    .where(and(eq(schema.inventoryItems.userId, userId), inArray(schema.inventoryItems.id, ids)));
}

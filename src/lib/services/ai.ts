import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { User } from "@/db/schema";
import { generateListing, type GeneratedListing } from "@/lib/ai/listing";
import { ownedItems } from "./items";
import { logActivity } from "./notify";

async function templateFor(user: User, templateId?: string | null) {
  const id = templateId ?? user.settings.defaultTemplateId;
  if (!id) return null;
  const [t] = await db
    .select()
    .from(schema.listingTemplates)
    .where(and(eq(schema.listingTemplates.id, id), eq(schema.listingTemplates.userId, user.id)));
  return t ?? null;
}

/**
 * Run the AI on an item's photos and write the result onto the item.
 * By default only empty fields are filled, so your edits are never clobbered.
 */
export async function generateForItem(
  user: User,
  itemId: string,
  opts: { overwrite?: boolean; templateId?: string | null; hint?: string } = {},
): Promise<GeneratedListing> {
  const [item] = await ownedItems(user.id, [itemId]);
  if (!item) throw new Error("Item not found");
  const photos = await db.select().from(schema.itemPhotos).where(eq(schema.itemPhotos.itemId, itemId));
  if (!photos.length) throw new Error("Add at least one photo first");
  const keys = photos.sort((a, b) => a.position - b.position).map((p) => p.path);
  const g = await generateListing(keys, await templateFor(user, opts.templateId), opts.hint || item.notes || undefined);

  const pick = <T,>(current: T, next: T, empty: (v: T) => boolean) => (opts.overwrite || empty(current) ? next : current);
  const emptyStr = (v: string) => !v.trim();
  const measurements = Object.fromEntries(g.measurements.map((m) => [m.name, m.value]));
  const confidence = Object.fromEntries(g.low_confidence_fields.map((f) => [f, 0.4]));

  await db
    .update(schema.inventoryItems)
    .set({
      title: pick(item.title, g.title, emptyStr),
      description: pick(item.description, g.description, emptyStr),
      brand: pick(item.brand, g.brand, emptyStr),
      category: pick(item.category, g.category, emptyStr),
      gender: pick(item.gender, g.gender, emptyStr),
      size: pick(item.size, g.size, emptyStr),
      color: pick(item.color, g.color, emptyStr),
      material: pick(item.material, g.material, emptyStr),
      condition: pick(item.condition, g.condition, emptyStr),
      tags: pick(item.tags, g.style_tags, (v) => v.length === 0),
      measurements: pick(item.measurements, measurements, (v) => Object.keys(v).length === 0),
      priceCents: pick(item.priceCents, Math.round(g.suggested_price_usd * 100), (v) => !v),
      floorPriceCents: pick(item.floorPriceCents, Math.round(g.price_low_usd * 100), (v) => !v),
      aiGenerated: true,
      aiConfidence: confidence,
      updatedAt: new Date(),
    })
    .where(eq(schema.inventoryItems.id, itemId));
  await logActivity(user.id, g.mock ? "Generated demo listing (no AI key set)" : "Generated listing with AI", { itemId });
  return g;
}

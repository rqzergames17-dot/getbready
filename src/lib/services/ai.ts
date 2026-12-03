import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { User } from "@/db/schema";
import { generateListing, manualPrompt, parseManualListing, type GeneratedListing } from "@/lib/ai/listing";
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
 * Write an AI listing onto an item. By default only empty fields are filled,
 * so your own edits are never clobbered.
 */
async function applyListing(itemId: string, g: GeneratedListing, overwrite: boolean) {
  const [item] = await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, itemId));
  const pick = <T,>(current: T, next: T, empty: (v: T) => boolean) => (overwrite || empty(current) ? next : current);
  const emptyStr = (v: string) => !v.trim();
  const cents = (usd: number) => (usd > 0 ? Math.round(usd * 100) : null);
  const measurements = Object.fromEntries(g.measurements.filter((m) => m.name && m.value).map((m) => [m.name, m.value]));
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
      priceCents: pick(item.priceCents, cents(g.suggested_price_usd), (v) => !v),
      // floorPriceCents is left alone on purpose: "lowest you'll take" must come from
      // the seller's cost and sold comps, not from a guess based on photos.
      // Designer facts: an empty reply (older prompt, or unreadable tag) never wipes what's there.
      styleCode: g.style_code && (overwrite || !item.styleCode.trim()) ? g.style_code : item.styleCode,
      retailPriceCents: cents(g.retail_price_usd) && (overwrite || !item.retailPriceCents) ? cents(g.retail_price_usd) : item.retailPriceCents,
      platformCopy:
        Object.keys(g.platformCopy).length && (overwrite || Object.keys(item.platformCopy).length === 0) ? g.platformCopy : item.platformCopy,
      aiGenerated: true,
      aiConfidence: confidence,
      updatedAt: new Date(),
    })
    .where(eq(schema.inventoryItems.id, itemId));
}

/** Automatic mode: needs ANTHROPIC_API_KEY (paid per listing). */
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
  await applyListing(itemId, g, !!opts.overwrite);
  await logActivity(user.id, g.mock ? "Generated demo listing" : "Generated listing with AI", { itemId });
  return g;
}

/** Free mode, step 1: the prompt to paste into the Claude app with the photos. */
export async function manualPromptForItem(user: User, itemId: string): Promise<string> {
  const [item] = await ownedItems(user.id, [itemId]);
  if (!item) throw new Error("Item not found");
  return manualPrompt(await templateFor(user), item.notes || undefined);
}

/** Free mode, step 2: apply what the seller pasted back from the Claude app. Overwrites, since they asked for it. */
export async function applyManualForItem(user: User, itemId: string, pasted: string): Promise<GeneratedListing> {
  const [item] = await ownedItems(user.id, [itemId]);
  if (!item) throw new Error("Item not found");
  const g = parseManualListing(pasted, await templateFor(user));
  await applyListing(itemId, g, true);
  await logActivity(user.id, "Filled listing from the Claude app (free mode)", { itemId });
  return g;
}

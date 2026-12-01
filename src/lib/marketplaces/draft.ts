import type { ConnectionSettings, InventoryItem, ItemPhoto } from "@/db/schema";
import { signedFileUrl } from "@/lib/signed-url";
import { MARKETPLACES, type MarketplaceId } from "./registry";
import { applyPriceRules, fitText, mapCategory, mapCondition, normalizeSize, parseCategory } from "./mapping";
import type { ListingDraft } from "./types";

const SIZELESS_TOPS = new Set(["Bags", "Accessories", "Other"]);

export function buildDraft(
  market: MarketplaceId,
  item: InventoryItem,
  photos: ItemPhoto[],
  settings: ConnectionSettings = {},
): ListingDraft {
  const info = MARKETPLACES[market];
  const ordered = [...photos].sort((a, b) => a.position - b.position).slice(0, info.photosMax || 0);
  const keys = ordered.map((p) => p.cleanedPath ?? p.path);
  const base = item.priceCents ?? 0;
  const description = info.titleMax == null && item.title
    // Platforms without a title field (Depop, Instagram) lead with the title line.
    ? `${item.title}\n\n${item.description}`
    : item.description;

  return {
    marketplace: market,
    itemId: item.id,
    sku: item.sku,
    title: fitText(item.title, info.titleMax),
    description: fitText(withMeasurements(description, item.measurements), info.descriptionMax || null),
    priceCents: base > 0 ? applyPriceRules(base, settings) : 0,
    brand: item.brand,
    category: mapCategory(market, item.category, item.gender),
    canonicalCategory: item.category,
    gender: item.gender,
    size: normalizeSize(item.size),
    color: item.color,
    material: item.material,
    condition: mapCondition(market, item.condition),
    canonicalCondition: item.condition,
    tags: item.tags,
    measurements: item.measurements,
    photoUrls: keys.map((k) => signedFileUrl(k)),
    photoKeys: keys,
    weightOz: item.weightOz,
  };
}

function withMeasurements(desc: string, m: Record<string, string>): string {
  const entries = Object.entries(m).filter(([, v]) => v);
  if (!entries.length || /measurements/i.test(desc)) return desc;
  return `${desc}\n\nMeasurements (flat):\n${entries.map(([k, v]) => `- ${k}: ${v}`).join("\n")}`;
}

/** Checks shared by every marketplace. Adapters add their own on top. */
export function commonValidation(d: ListingDraft): string[] {
  const info = MARKETPLACES[d.marketplace];
  const errors: string[] = [];
  if (!info.listsItems) {
    errors.push(`${info.name} is consignment-only: send items through their consign flow and import payouts instead.`);
    return errors;
  }
  if (info.titleMax != null && !d.title.trim()) errors.push("Title is required");
  if (!d.description.trim()) errors.push("Description is required");
  if (d.priceCents <= 0) errors.push("Price is required");
  if (d.photoKeys.length === 0) errors.push("At least one photo is required");
  if (!d.canonicalCategory.trim()) errors.push("Category is required");
  if (!d.canonicalCondition.trim()) errors.push("Condition is required");
  const { top } = parseCategory(d.canonicalCategory);
  if (!d.size.trim() && top && !SIZELESS_TOPS.has(top)) errors.push("Size is required for clothing and shoes");
  return errors;
}

export const MIN_PRICE_CENTS: Partial<Record<MarketplaceId, number>> = {
  poshmark: 300,
  mercari: 100,
  depop: 100,
  ebay: 99,
  grailed: 100,
};

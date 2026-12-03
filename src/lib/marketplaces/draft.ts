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
  const copy = item.platformCopy ?? {};
  const styleCode = (item.styleCode ?? "").trim();
  // Platforms without a title field (Depop, Instagram) lead with a first line.
  const leadLine = (copy.depopFirstLine || item.title).trim();
  let description = info.titleMax == null && leadLine ? `${leadLine}\n\n${item.description}` : item.description;
  if (styleCode && !description.toLowerCase().includes(styleCode.toLowerCase())) description = `${description.trimEnd()}\n\nStyle code: ${styleCode}`;

  return {
    marketplace: market,
    itemId: item.id,
    sku: item.sku,
    title: fitText(platformTitle(market, item), info.titleMax),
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
    tags: platformTags(market, item),
    measurements: item.measurements,
    photoUrls: keys.map((k) => signedFileUrl(k)),
    photoKeys: keys,
    weightOz: item.weightOz,
    styleCode,
    retailPriceCents: item.retailPriceCents ?? null,
    itemSpecifics: market === "ebay" ? ebaySpecifics(copy.ebaySpecifics ?? [], styleCode) : [],
  };
}

/** The marketplace's own title when one was written for it, else the shared title. */
function platformTitle(market: MarketplaceId, item: InventoryItem): string {
  const c = item.platformCopy ?? {};
  const own = market === "ebay" ? c.ebayTitle : market === "grailed" ? c.grailedTitle : market === "poshmark" ? c.poshmarkTitle : "";
  return (own || item.title).trim();
}

function platformTags(market: MarketplaceId, item: InventoryItem): string[] {
  const c = item.platformCopy ?? {};
  if (market === "grailed" && c.grailedTags?.length) return c.grailedTags;
  if (market === "depop" && c.depopHashtags?.length) return c.depopHashtags.map((t) => `#${t.replace(/^#+/, "")}`);
  return item.tags;
}

/** eBay item specifics; "Style Code" always mirrors the item's style code field. */
function ebaySpecifics(specs: { name: string; value: string }[], styleCode: string) {
  const out = specs.filter((s) => s.name.trim() && s.value.trim() && !/^style\s*code$/i.test(s.name.trim()));
  if (styleCode) out.push({ name: "Style Code", value: styleCode });
  return out;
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

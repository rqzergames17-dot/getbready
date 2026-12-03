import type { InventoryItem } from "@/db/schema";

// One-tap searches for sold comps. These only open the marketplace's own
// search in a new tab; nothing is fetched or scraped.

export type CompLink = { label: string; url: string; hint?: string };

/** Search words for comps: brand + the most specific name we have. */
export function compsQuery(item: Pick<InventoryItem, "brand" | "styleCode" | "title" | "platformCopy">): string {
  const brand = item.brand.trim();
  const specific = (item.platformCopy?.productName || item.styleCode || item.title || "").trim();
  if (!specific) return brand;
  if (brand && specific.toLowerCase().startsWith(brand.toLowerCase())) return specific;
  return [brand, specific].filter(Boolean).join(" ");
}

export function compsLinks(query: string): CompLink[] {
  const q = encodeURIComponent(query);
  return [
    { label: "eBay sold", url: `https://www.ebay.com/sch/i.html?_nkw=${q}&LH_Sold=1&LH_Complete=1` },
    { label: "Grailed", url: `https://www.grailed.com/shop?query=${q}`, hint: "tap the Sold filter" },
    { label: "StockX", url: `https://stockx.com/search?s=${q}` },
  ];
}

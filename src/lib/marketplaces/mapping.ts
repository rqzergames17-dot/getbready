import type { MarketplaceId } from "./registry";
import { MARKETPLACES } from "./registry";
import type { ConnectionSettings } from "@/db/schema";

// ---------- Canonical taxonomy ----------

export const GENDERS = ["women", "men", "unisex", "kids"] as const;
export type Gender = (typeof GENDERS)[number];

export const CATEGORY_TREE: Record<string, string[]> = {
  Tops: ["T-Shirts", "Shirts", "Blouses", "Sweaters", "Hoodies & Sweatshirts", "Tank Tops", "Polos", "Jerseys"],
  Bottoms: ["Jeans", "Pants", "Shorts", "Skirts", "Leggings", "Sweatpants & Joggers"],
  Dresses: ["Mini", "Midi", "Maxi", "Jumpsuits & Rompers"],
  Outerwear: ["Jackets", "Coats", "Vests", "Blazers", "Windbreakers"],
  Activewear: ["Tops", "Bottoms", "Sports Bras", "Tracksuits"],
  Shoes: ["Sneakers", "Boots", "Heels", "Flats", "Sandals", "Loafers", "Dress Shoes", "Slippers"],
  Bags: ["Handbags", "Backpacks", "Totes", "Crossbody", "Wallets"],
  Accessories: ["Hats", "Belts", "Scarves", "Sunglasses", "Jewelry", "Watches", "Ties"],
  Swim: ["One-Piece", "Bikinis", "Trunks", "Cover-Ups"],
  Other: ["Other"],
};

export const CONDITIONS = ["nwt", "nwot", "excellent", "good", "fair"] as const;
export type Condition = (typeof CONDITIONS)[number];

export const CONDITION_LABELS: Record<Condition, string> = {
  nwt: "New with tags",
  nwot: "New without tags",
  excellent: "Pre-owned: Excellent",
  good: "Pre-owned: Good",
  fair: "Pre-owned: Fair",
};

/** "Women > Tops > Blouses" -> parts. Tolerates partial paths. */
export function parseCategory(path: string): { gender: string; top: string; sub: string } {
  const [gender = "", top = "", sub = ""] = path.split(">").map((s) => s.trim());
  return { gender, top, sub };
}

export function buildCategory(gender: string, top: string, sub: string): string {
  return [gender, top, sub].filter(Boolean).join(" > ");
}

/** Starter measurement rows for a category, so the seller measures what buyers ask about. */
export function starterMeasurements(top: string, sub = ""): string[] {
  if (top === "Bottoms" || (top === "Activewear" && sub === "Bottoms")) return ["Waist (flat)", "Inseam", "Front rise", "Thigh", "Leg opening"];
  if (top === "Tops" || top === "Outerwear" || (top === "Activewear" && sub === "Tops")) return ["Pit to pit", "Length", "Shoulder", "Sleeve"];
  return ["Pit to pit", "Length"];
}

// ---------- Per-marketplace mapping ----------

const DEPARTMENT_LABELS: Partial<Record<MarketplaceId, Record<string, string>>> = {
  depop: { women: "Womenswear", men: "Menswear", kids: "Kidswear", unisex: "Everything else" },
  grailed: { men: "Menswear", women: "Womenswear", unisex: "Menswear", kids: "Menswear" },
  ebay: {
    women: "Clothing, Shoes & Accessories > Women",
    men: "Clothing, Shoes & Accessories > Men",
    kids: "Clothing, Shoes & Accessories > Kids",
    unisex: "Clothing, Shoes & Accessories > Unisex",
  },
};

// Where a marketplace names a category differently from our canonical name.
const CATEGORY_RENAMES: Partial<Record<MarketplaceId, Record<string, string>>> = {
  poshmark: { "Hoodies & Sweatshirts": "Sweatshirts & Hoodies", Outerwear: "Jackets & Coats", Bottoms: "Pants & Jumpsuits" },
  mercari: { Tops: "Tops & blouses", "Hoodies & Sweatshirts": "Hoodies", Bottoms: "Pants" },
  depop: { "Hoodies & Sweatshirts": "Hoodies", Bottoms: "Bottoms" },
  // Grailed menswear subcategory names as seen on grailed.com (they can change, so the helper says "pick this").
  grailed: {
    "Hoodies & Sweatshirts": "Sweatshirts & Hoodies",
    Sweaters: "Sweaters & Knitwear",
    Shirts: "Button Ups",
    Jeans: "Denim",
    Pants: "Casual Pants",
  },
};

/**
 * Best-effort category path for a marketplace. Real category trees differ and
 * change, so the extension shows this as a hint and eBay's API path asks
 * eBay's own category-suggestion service instead.
 */
export function mapCategory(market: MarketplaceId, canonical: string, gender: string): string {
  const { top, sub } = parseCategory(canonical);
  const g = (gender || parseCategory(canonical).gender || "").toLowerCase();
  const dept = DEPARTMENT_LABELS[market]?.[g] ?? (g ? g[0].toUpperCase() + g.slice(1) : "");
  const rename = CATEGORY_RENAMES[market] ?? {};
  // Some platforms treat Jeans as a top-level category under Women/Men.
  if (market === "poshmark" && sub === "Jeans") return buildCategory(dept, "Jeans", "");
  // A rename keyed by a top-level name (e.g. "Bottoms") only applies at the top level.
  const subName = sub in CATEGORY_TREE ? sub : (rename[sub] ?? sub);
  return buildCategory(dept, rename[top] ?? top, subName);
}

export function mapCondition(market: MarketplaceId, c: string): string {
  const cond = (CONDITIONS as readonly string[]).includes(c) ? (c as Condition) : "good";
  switch (market) {
    case "ebay":
      return { nwt: "NEW", nwot: "NEW_OTHER", excellent: "USED_EXCELLENT", good: "USED_GOOD", fair: "USED_ACCEPTABLE" }[cond];
    case "mercari":
      return { nwt: "New", nwot: "Like new", excellent: "Like new", good: "Good", fair: "Fair" }[cond];
    case "depop":
      return { nwt: "Brand new", nwot: "Like new", excellent: "Used - Excellent", good: "Used - Good", fair: "Used - Fair" }[cond];
    case "poshmark":
      return cond === "nwt" ? "New With Tags" : "Not New With Tags";
    case "grailed":
      // Grailed's own condition options.
      return { nwt: "New/Never Worn", nwot: "New/Never Worn", excellent: "Gently Used", good: "Used", fair: "Very Worn" }[cond];
    default:
      return CONDITION_LABELS[cond];
  }
}

const LETTER_SIZES: Record<string, string> = {
  "extra small": "XS",
  xsmall: "XS",
  small: "S",
  medium: "M",
  med: "M",
  large: "L",
  "extra large": "XL",
  xlarge: "XL",
  xxl: "XXL",
  "2xl": "XXL",
  xxxl: "3XL",
};

/** Normalize sizes: "medium" -> "M", "us 9" -> "9", "W32 L30" kept as-is. */
export function normalizeSize(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  const lower = s.toLowerCase();
  if (LETTER_SIZES[lower]) return LETTER_SIZES[lower];
  if (/^(xxs|xs|s|m|l|xl|xxl|[2-5]xl)$/i.test(s)) return s.toUpperCase();
  const us = lower.match(/^us\s*(\d+(\.5)?)$/);
  if (us) return us[1];
  return s;
}

// ---------- Pricing ----------

export function applyPriceRules(baseCents: number, rules: ConnectionSettings = {}): number {
  let p = baseCents;
  if (rules.markupPercent) p = p * (1 + rules.markupPercent / 100);
  if (rules.markupFlatCents) p += rules.markupFlatCents;
  p = Math.round(p);
  switch (rules.rounding) {
    case "whole":
      return Math.ceil(p / 100) * 100;
    case "99": {
      const dollars = Math.ceil((p + 1) / 100); // 23.40 -> 23.99, 24.00 -> 24.99
      return dollars * 100 - 1;
    }
    case "5":
      return Math.ceil(p / 500) * 500;
    default:
      return p;
  }
}

/** Smallest price drop that's worth making: Grailed and Poshmark only notify likers at 10% or more. */
export const MIN_DROP_PERCENT = 10;

/**
 * The next automatic price drop, or null when it shouldn't happen:
 * no floor set (never drop blind), already at/below the floor, or the floor
 * would clamp the drop below 10% (a small drop notifies nobody).
 */
export function nextDropPrice(priceCents: number, floorCents: number | null | undefined, pct: number): number | null {
  if (floorCents == null || priceCents <= floorCents) return null;
  const p = Math.max(pct || 0, MIN_DROP_PERCENT);
  const next = Math.max(floorCents, Math.round(priceCents * (1 - p / 100)));
  if ((priceCents - next) * 100 < priceCents * MIN_DROP_PERCENT) return null;
  return next;
}

/** Counter for an offer below your floor: halfway between offer and list (whole dollars), never below the floor. */
export function counterOffer(offerCents: number, listCents: number, floorCents: number): number {
  return Math.max(floorCents, Math.round((offerCents + listCents) / 200) * 100);
}

// ---------- Text fitting ----------

/** Cut at a word boundary so titles never end mid-word. */
export function fitText(s: string, max: number | null): string {
  if (max == null || s.length <= max) return s;
  const cut = s.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trim();
}

export function marketplaceLimits(market: MarketplaceId) {
  const m = MARKETPLACES[market];
  return { titleMax: m.titleMax, descriptionMax: m.descriptionMax, photosMax: m.photosMax };
}

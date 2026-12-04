// Static facts about each marketplace. Fee numbers are ESTIMATES used to
// pre-fill sales; marketplaces change fees often, so every sale's fees stay
// editable and the real number from the payout should win.

export type ConnectionMode = "api" | "extension" | "assisted" | "mock";

export type MarketplaceId =
  | "ebay"
  | "poshmark"
  | "mercari"
  | "depop"
  | "vinted"
  | "grailed"
  | "kidizen"
  | "curtsy"
  | "vestiaire"
  | "therealreal"
  | "whatnot"
  | "facebook"
  | "instagram"
  | "shopify";

/** What a fee percentage is charged on. */
export type FeeBase = "item" | "item_ship" | "item_ship_tax";

/** One part of a marketplace's fee (e.g. Grailed commission, Grailed payment processing). */
export type FeeComponent = {
  label: string;
  percent: number;
  fixedCents?: number;
  base: FeeBase;
  /** Different terms when the base amount is BELOW thresholdCents (strictly less). */
  under?: { thresholdCents: number; percent?: number; fixedCents?: number; minFeeCents?: number };
};

export type FeeModel = {
  components: FeeComponent[];
  /** Flat fee instead of the components when the item price is AT OR BELOW the threshold (Poshmark: $2.95 at $15 and under). */
  flatUnder?: { thresholdCents: number; feeCents: number };
  note: string;
  /** Date the numbers were last checked on the marketplace's own pages. Missing = unverified estimate. */
  verifiedAt?: string;
  sourceUrl?: string;
};

/** A simple "x% + y¢ on the item price" estimate that hasn't been verified. */
const estimate = (percent: number, fixedCents: number, note: string): FeeModel => ({
  components: [{ label: "Fees", percent, fixedCents, base: "item" }],
  note,
});

export type MarketplaceInfo = {
  id: MarketplaceId;
  name: string;
  group: "core" | "luxury_social";
  color: string;
  modes: ConnectionMode[]; // allowed modes, first = preferred
  titleMax: number | null; // null = platform has no separate title field
  descriptionMax: number;
  photosMax: number;
  newListingUrl: string; // where assisted/extension mode opens the listing form
  saleEmailFrom: string[]; // sender domains for sale-detection emails
  fees: FeeModel;
  listsItems: boolean; // false for consignment (we only import payouts)
  requiresApproval?: string; // explains why a real API isn't usable out of the box
};

export const MARKETPLACES: Record<MarketplaceId, MarketplaceInfo> = {
  ebay: {
    id: "ebay",
    name: "eBay",
    group: "core",
    color: "#0064d2",
    modes: ["api", "assisted", "mock"],
    titleMax: 80,
    descriptionMax: 4000,
    photosMax: 24,
    newListingUrl: "https://www.ebay.com/sl/sell",
    saleEmailFrom: ["ebay.com"],
    fees: {
      components: [
        // Orders of $10.00 or less pay a 30¢ per-order fee instead of 40¢.
        { label: "Final value fee", percent: 13.6, fixedCents: 40, base: "item_ship_tax", under: { thresholdCents: 1001, fixedCents: 30 } },
      ],
      note: "13.6% of the order total (item + shipping + sales tax) + 40¢ per order (30¢ at $10 or less), clothing, Above Standard/Top Rated sellers. Below Standard sellers pay more.",
      verifiedAt: "2026-12-03",
      sourceUrl: "https://www.ebay.com/help/selling/fees-credits-invoices/selling-fees?id=4822",
    },
    listsItems: true,
  },
  poshmark: {
    id: "poshmark",
    name: "Poshmark",
    group: "core",
    color: "#7f0353",
    modes: ["extension", "assisted", "mock"],
    titleMax: 80,
    descriptionMax: 1500,
    photosMax: 16,
    newListingUrl: "https://poshmark.com/create-listing",
    saleEmailFrom: ["poshmark.com"],
    fees: {
      components: [{ label: "Commission", percent: 20, base: "item" }],
      flatUnder: { thresholdCents: 1500, feeCents: 295 },
      note: "20% on sales over $15, flat $2.95 at $15 and under",
      verifiedAt: "2026-12-03",
    },
    listsItems: true,
  },
  mercari: {
    id: "mercari",
    name: "Mercari",
    group: "core",
    color: "#4dc9ff",
    modes: ["extension", "assisted", "mock"],
    titleMax: 80,
    descriptionMax: 1000,
    photosMax: 12,
    newListingUrl: "https://www.mercari.com/sell/",
    saleEmailFrom: ["mercari.com"],
    fees: {
      components: [{ label: "Selling fee", percent: 10, base: "item_ship" }],
      note: "10% of item + buyer-paid shipping, no processing fee (buyers pay their own protection fee)",
      verifiedAt: "2026-12-03",
    },
    listsItems: true,
  },
  depop: {
    id: "depop",
    name: "Depop",
    group: "core",
    color: "#ff2300",
    modes: ["extension", "assisted", "mock"],
    titleMax: null,
    descriptionMax: 1000,
    photosMax: 8, // 4 in the phone app, 8 on depop.com
    newListingUrl: "https://www.depop.com/products/create/",
    saleEmailFrom: ["depop.com"],
    fees: {
      components: [{ label: "Payment processing", percent: 3.3, fixedCents: 45, base: "item_ship_tax" }],
      note: "US: no selling fee; 3.3% + 45¢ processing on item + shipping + tax. Optional Boosted Listings cost 12% more.",
      verifiedAt: "2026-12-03",
    },
    listsItems: true,
  },
  vinted: {
    id: "vinted",
    name: "Vinted",
    group: "core",
    color: "#09b1ba",
    modes: ["assisted", "mock"],
    titleMax: 100,
    descriptionMax: 2000,
    photosMax: 20,
    newListingUrl: "https://www.vinted.com/items/new",
    saleEmailFrom: ["vinted.com"],
    fees: { components: [], note: "US: no seller fee; the buyer pays Vinted's fee", verifiedAt: "2026-12-03" },
    listsItems: true,
  },
  grailed: {
    id: "grailed",
    name: "Grailed",
    group: "core",
    color: "#000000",
    modes: ["assisted", "mock"],
    titleMax: 60,
    descriptionMax: 2000,
    photosMax: 16,
    newListingUrl: "https://www.grailed.com/sell/new",
    saleEmailFrom: ["grailed.com"],
    fees: {
      components: [
        { label: "Commission", percent: 9, base: "item", under: { thresholdCents: 12000, percent: 6, minFeeCents: 199 } },
        { label: "Payment processing", percent: 3.49, fixedCents: 49, base: "item_ship" },
      ],
      note: "Commission 9% ($120 and up) or 6% with a $1.99 minimum (under $120), plus 3.49% + 49¢ processing (US buyer, Stripe payouts set up). International buyers: 4.99% processing.",
      verifiedAt: "2026-12-03",
    },
    listsItems: true,
  },
  kidizen: {
    id: "kidizen",
    name: "Kidizen",
    group: "core",
    color: "#f7a8b8",
    modes: ["assisted", "mock"],
    titleMax: 60,
    descriptionMax: 1000,
    photosMax: 8,
    newListingUrl: "https://www.kidizen.com/sell",
    saleEmailFrom: ["kidizen.com"],
    fees: estimate(12, 0, "Estimate"),
    listsItems: true,
  },
  curtsy: {
    id: "curtsy",
    name: "Curtsy",
    group: "core",
    color: "#ff6f91",
    modes: ["assisted", "mock"],
    titleMax: 60,
    descriptionMax: 1000,
    photosMax: 8,
    newListingUrl: "https://curtsyapp.com",
    saleEmailFrom: ["curtsyapp.com"],
    fees: estimate(20, 0, "Estimate"),
    listsItems: true,
  },
  vestiaire: {
    id: "vestiaire",
    name: "Vestiaire Collective",
    group: "luxury_social",
    color: "#1d1d1b",
    modes: ["assisted", "mock"],
    titleMax: 80,
    descriptionMax: 2000,
    photosMax: 12,
    newListingUrl: "https://us.vestiairecollective.com/sell-clothes-online/",
    saleEmailFrom: ["vestiairecollective.com"],
    fees: estimate(15, 0, "Estimate: commission varies by price tier"),
    listsItems: true,
  },
  therealreal: {
    id: "therealreal",
    name: "The RealReal",
    group: "luxury_social",
    color: "#222222",
    modes: ["assisted", "mock"],
    titleMax: null,
    descriptionMax: 0,
    photosMax: 0,
    newListingUrl: "https://www.therealreal.com/consign",
    saleEmailFrom: ["therealreal.com"],
    fees: estimate(45, 0, "Estimate: consignment commission varies widely"),
    listsItems: false,
  },
  whatnot: {
    id: "whatnot",
    name: "Whatnot",
    group: "luxury_social",
    color: "#ffd600",
    modes: ["assisted", "mock"],
    titleMax: 80,
    descriptionMax: 1000,
    photosMax: 8,
    newListingUrl: "https://www.whatnot.com/dashboard/inventory",
    saleEmailFrom: ["whatnot.com"],
    fees: estimate(10.9, 30, "Estimate: commission + processing"),
    listsItems: true,
  },
  facebook: {
    id: "facebook",
    name: "Facebook Marketplace",
    group: "luxury_social",
    color: "#1877f2",
    modes: ["assisted", "mock"],
    titleMax: 100,
    descriptionMax: 2000,
    photosMax: 10,
    newListingUrl: "https://www.facebook.com/marketplace/create/item",
    saleEmailFrom: ["facebookmail.com"],
    fees: estimate(10, 0, "Estimate for shipped orders; local pickup is free"),
    listsItems: true,
    requiresApproval: "Meta's commerce API needs business verification and app review",
  },
  instagram: {
    id: "instagram",
    name: "Instagram",
    group: "luxury_social",
    color: "#e1306c",
    modes: ["assisted", "mock"],
    titleMax: null,
    descriptionMax: 2200,
    photosMax: 10,
    newListingUrl: "https://www.instagram.com/",
    saleEmailFrom: [],
    fees: estimate(0, 0, "DM sales: no platform fee"),
    listsItems: true,
    requiresApproval: "Instagram Shop checkout needs a Meta commerce account",
  },
  shopify: {
    id: "shopify",
    name: "Shopify",
    group: "luxury_social",
    color: "#95bf47",
    modes: ["api", "assisted", "mock"],
    titleMax: 255,
    descriptionMax: 10000,
    photosMax: 50,
    newListingUrl: "https://admin.shopify.com/products/new",
    saleEmailFrom: ["shopify.com"],
    fees: estimate(2.9, 30, "Estimate: Shopify Payments processing"),
    listsItems: true,
  },
};

/**
 * Marketplaces the owner has switched off (fees too high). They disappear from
 * every screen, can't be crosslisted to, and their sale emails are ignored.
 * Definitions stay above so old records still show a proper name.
 */
export const DISABLED_MARKETPLACES: ReadonlySet<string> = new Set(["poshmark", "therealreal"]);

/** Owner's priority: lowest seller fees first. Used to order every marketplace list. */
const PRIORITY: MarketplaceId[] = ["vinted", "depop", "mercari", "grailed", "ebay"];

export function marketplaceRank(id: string): number {
  const i = PRIORITY.indexOf(id as MarketplaceId);
  return i === -1 ? PRIORITY.length : i;
}

export const MARKETPLACE_IDS = (Object.keys(MARKETPLACES) as MarketplaceId[])
  .filter((id) => !DISABLED_MARKETPLACES.has(id))
  .sort((a, b) => marketplaceRank(a) - marketplaceRank(b));

export function isMarketplaceId(s: string): s is MarketplaceId {
  return s in MARKETPLACES && !DISABLED_MARKETPLACES.has(s);
}

export function marketplaceName(id: string): string {
  return id in MARKETPLACES ? MARKETPLACES[id as MarketplaceId].name : id;
}

/** Marketplaces picked by default when crosslisting: the owner's low-fee priority. */
export const DEFAULT_CROSSLIST: MarketplaceId[] = ["vinted", "depop", "mercari"];

/**
 * Sales tax we ASSUME the buyer pays, for marketplaces that charge their fee on
 * the order total including tax (eBay, Depop). Real tax depends on the buyer's
 * state, so this is only an estimate.
 */
export const ASSUMED_TAX_RATE = 0.08;

export type FeeOptions = { shippingCents?: number; taxRate?: number };

/** Each fee component in cents (each one rounded on its own, then summed by estimateFeesCents). */
export function feeBreakdown(id: MarketplaceId, saleCents: number, opts: FeeOptions = {}): { label: string; cents: number }[] {
  const f = MARKETPLACES[id].fees;
  if (f.flatUnder && saleCents <= f.flatUnder.thresholdCents) return [{ label: "Flat fee", cents: f.flatUnder.feeCents }];
  const ship = opts.shippingCents ?? 0;
  const taxRate = opts.taxRate ?? ASSUMED_TAX_RATE;
  return f.components.map((c) => {
    const amount =
      c.base === "item" ? saleCents : c.base === "item_ship" ? saleCents + ship : (saleCents + ship) * (1 + taxRate);
    const u = c.under && amount < c.under.thresholdCents ? c.under : null;
    const pct = u?.percent ?? c.percent;
    const fixed = u?.fixedCents ?? c.fixedCents ?? 0;
    const cents = Math.max(Math.round((amount * pct) / 100), u?.minFeeCents ?? 0) + fixed;
    return { label: c.label, cents };
  });
}

/**
 * Estimated marketplace fees in cents for a sale. Shipping is what the buyer
 * paid for shipping (0 when it's included in the price). Always an estimate:
 * the real payout wins, and every sale's fee stays editable.
 */
export function estimateFeesCents(id: MarketplaceId, saleCents: number, opts: FeeOptions = {}): number {
  if (saleCents <= 0) return 0;
  return feeBreakdown(id, saleCents, opts).reduce((a, c) => a + c.cents, 0);
}

/**
 * Brands seen on eBay's Authenticity Guarantee brand list (pages.ebay.com/ag-brands,
 * checked 2026-12-03). Only names actually seen there; the list changes.
 */
export const AG_APPAREL_BRANDS = [
  "Amiri",
  "Gallery Dept.",
  "Rhude",
  "Fear Of God",
  "Essentials",
  "Chrome Hearts",
  "Palm Angels",
  "Off-White",
  "Hellstar",
  "SP5DER",
  "Denim Tears",
  "Supreme",
  "Stüssy",
  "Kith",
];

const normBrand = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\.+$/, "")
    .replace(/\s+/g, " ");

/** eBay Authenticity Guarantee hint for apparel, or null when it doesn't apply. */
export function ebayAuthenticityHint(brand: string, gender: string, priceCents: number): string | null {
  if (!["men", "women"].includes(gender.toLowerCase())) return null;
  const b = normBrand(brand);
  if (!b || !AG_APPAREL_BRANDS.some((x) => normBrand(x) === b)) return null;
  if (priceCents >= 50000) return "eBay authenticates this free (blue check) at $500+";
  if (priceCents >= 20000) return "Buyer can add eBay authentication for $20";
  return null;
}

/** Real API credentials present in the environment? */
export function apiConfigured(id: MarketplaceId): boolean {
  if (id === "ebay") return Boolean(process.env.EBAY_CLIENT_ID && process.env.EBAY_CLIENT_SECRET && process.env.EBAY_RU_NAME);
  if (id === "shopify") return Boolean(process.env.SHOPIFY_STORE_DOMAIN && process.env.SHOPIFY_ADMIN_TOKEN);
  return false;
}

export function defaultMode(id: MarketplaceId): ConnectionMode {
  const modes = MARKETPLACES[id].modes;
  if (modes[0] === "api") return apiConfigured(id) ? "api" : "assisted";
  return modes[0];
}

export const MODE_LABELS: Record<ConnectionMode, string> = {
  api: "Official API (fully automatic)",
  extension: "Browser extension (fills the form, you click List)",
  assisted: "Assisted (copy & paste helpers)",
  mock: "DEMO: fake, nothing is actually posted",
};

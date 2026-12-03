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

export type FeeModel = {
  percent: number; // of sale price
  fixedCents: number; // per order
  note: string;
  // Optional flat fee below a threshold (e.g. Poshmark-style "$X under $15")
  flatUnder?: { thresholdCents: number; feeCents: number };
};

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
    fees: { percent: 13.6, fixedCents: 40, note: "Estimate for clothing final value fee + per-order fee" },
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
      percent: 20,
      fixedCents: 0,
      flatUnder: { thresholdCents: 1500, feeCents: 295 },
      note: "Estimate: 20% over $15, flat fee under $15",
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
    fees: { percent: 10, fixedCents: 50, note: "Estimate: selling fee + payment processing" },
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
    photosMax: 4,
    newListingUrl: "https://www.depop.com/products/create/",
    saleEmailFrom: ["depop.com"],
    fees: { percent: 3.3, fixedCents: 45, note: "Estimate: payment processing (US)" },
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
    fees: { percent: 0, fixedCents: 0, note: "Estimate: buyer pays protection fee" },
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
    fees: { percent: 12.5, fixedCents: 49, note: "Estimate: commission + processing" },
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
    fees: { percent: 12, fixedCents: 0, note: "Estimate" },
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
    fees: { percent: 20, fixedCents: 0, note: "Estimate" },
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
    fees: { percent: 15, fixedCents: 0, note: "Estimate: commission varies by price tier" },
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
    fees: { percent: 45, fixedCents: 0, note: "Estimate: consignment commission varies widely" },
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
    fees: { percent: 10.9, fixedCents: 30, note: "Estimate: commission + processing" },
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
    fees: { percent: 10, fixedCents: 0, note: "Estimate for shipped orders; local pickup is free" },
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
    fees: { percent: 0, fixedCents: 0, note: "DM sales: no platform fee" },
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
    fees: { percent: 2.9, fixedCents: 30, note: "Estimate: Shopify Payments processing" },
    listsItems: true,
  },
};

export const MARKETPLACE_IDS = Object.keys(MARKETPLACES) as MarketplaceId[];

export function isMarketplaceId(s: string): s is MarketplaceId {
  return s in MARKETPLACES;
}

export function marketplaceName(id: string): string {
  return isMarketplaceId(id) ? MARKETPLACES[id].name : id;
}

export function estimateFeesCents(id: MarketplaceId, saleCents: number): number {
  const f = MARKETPLACES[id].fees;
  if (f.flatUnder && saleCents < f.flatUnder.thresholdCents) return f.flatUnder.feeCents;
  return Math.round((saleCents * f.percent) / 100) + f.fixedCents;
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

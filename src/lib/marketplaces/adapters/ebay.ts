import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { decryptJson, encryptJson } from "@/lib/crypto";
import { commonValidation, MIN_PRICE_CENTS } from "../draft";
import type { AdapterContext, ListingDraft, MarketplaceAdapter, RemoteSale } from "../types";
import { MarketplaceError } from "../types";

// eBay Sell APIs (Inventory, Account, Fulfillment, Taxonomy).
// Needs EBAY_CLIENT_ID / EBAY_CLIENT_SECRET / EBAY_RU_NAME from developer.ebay.com,
// and on the seller account: business policies (shipping/payment/returns) and an
// inventory location. Without those eBay refuses to publish, and we say so.

type EbayTokens = { accessToken: string; refreshToken: string; expiresAt: number; refreshExpiresAt: number };

const SCOPES = [
  "https://api.ebay.com/oauth/api_scope",
  "https://api.ebay.com/oauth/api_scope/sell.inventory",
  "https://api.ebay.com/oauth/api_scope/sell.account",
  "https://api.ebay.com/oauth/api_scope/sell.fulfillment",
];

function sandbox() {
  return (process.env.EBAY_ENV ?? "sandbox") !== "production";
}
const apiBase = () => (sandbox() ? "https://api.sandbox.ebay.com" : "https://api.ebay.com");
const authBase = () => (sandbox() ? "https://auth.sandbox.ebay.com" : "https://auth.ebay.com");
const itemUrl = (listingId: string) => `https://www.${sandbox() ? "sandbox." : ""}ebay.com/itm/${listingId}`;

function basicAuth() {
  return "Basic " + Buffer.from(`${process.env.EBAY_CLIENT_ID}:${process.env.EBAY_CLIENT_SECRET}`).toString("base64");
}

export function ebayAuthorizeUrl(state: string): string {
  const u = new URL(`${authBase()}/oauth2/authorize`);
  u.searchParams.set("client_id", process.env.EBAY_CLIENT_ID ?? "");
  u.searchParams.set("response_type", "code");
  u.searchParams.set("redirect_uri", process.env.EBAY_RU_NAME ?? "");
  u.searchParams.set("scope", SCOPES.join(" "));
  u.searchParams.set("state", state);
  return u.toString();
}

async function tokenRequest(body: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await fetch(`${apiBase()}/identity/v1/oauth2/token`, {
    method: "POST",
    headers: { Authorization: basicAuth(), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok) throw new MarketplaceError(`eBay sign-in failed: ${json.error_description ?? res.status}`);
  return json;
}

export async function ebayExchangeCode(code: string): Promise<EbayTokens> {
  const j = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: process.env.EBAY_RU_NAME ?? "" });
  const now = Date.now();
  return {
    accessToken: String(j.access_token),
    refreshToken: String(j.refresh_token),
    expiresAt: now + Number(j.expires_in) * 1000,
    refreshExpiresAt: now + Number(j.refresh_token_expires_in) * 1000,
  };
}

async function accessToken(ctx: AdapterContext): Promise<string> {
  const t = decryptJson<EbayTokens>(ctx.connection.credentialsEnc);
  if (!t) throw new MarketplaceError("eBay is not connected. Connect it in Settings → Marketplaces.");
  if (t.expiresAt - 60_000 > Date.now()) return t.accessToken;
  if (t.refreshExpiresAt < Date.now()) throw new MarketplaceError("eBay sign-in expired. Reconnect eBay in Settings.");
  const j = await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refreshToken, scope: SCOPES.join(" ") });
  const next: EbayTokens = { ...t, accessToken: String(j.access_token), expiresAt: Date.now() + Number(j.expires_in) * 1000 };
  await db
    .update(schema.marketplaceConnections)
    .set({ credentialsEnc: encryptJson(next) })
    .where(eq(schema.marketplaceConnections.id, ctx.connection.id));
  return next.accessToken;
}

async function ebay<T>(ctx: AdapterContext, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${apiBase()}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${await accessToken(ctx)}`,
      "Content-Type": "application/json",
      "Content-Language": "en-US",
      Accept: "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const errs: string[] = (json.errors ?? []).map((e: { message?: string; longMessage?: string }) => e.longMessage ?? e.message ?? "");
    throw new MarketplaceError(`eBay ${method} ${path.split("?")[0]} failed (${res.status})`, errs.filter(Boolean), res.status >= 500 || res.status === 429);
  }
  return json as T;
}

async function suggestCategoryId(ctx: AdapterContext, d: ListingDraft): Promise<string> {
  const tree = await ebay<{ categoryTreeId: string }>(ctx, "GET", "/commerce/taxonomy/v1/get_default_category_tree_id?marketplace_id=EBAY_US");
  const q = encodeURIComponent([d.gender, d.canonicalCategory.split(">").slice(1).join(" "), d.brand].join(" ").trim() || d.title);
  const sug = await ebay<{ categorySuggestions?: Array<{ category: { categoryId: string } }> }>(
    ctx,
    "GET",
    `/commerce/taxonomy/v1/category_tree/${tree.categoryTreeId}/get_category_suggestions?q=${q}`,
  );
  const id = sug.categorySuggestions?.[0]?.category.categoryId;
  if (!id) throw new MarketplaceError("eBay could not suggest a category", ["Set a more specific category"]);
  return id;
}

async function listingPolicies(ctx: AdapterContext) {
  const [f, p, r] = await Promise.all([
    ebay<{ fulfillmentPolicies?: Array<{ fulfillmentPolicyId: string }> }>(ctx, "GET", "/sell/account/v1/fulfillment_policy?marketplace_id=EBAY_US"),
    ebay<{ paymentPolicies?: Array<{ paymentPolicyId: string }> }>(ctx, "GET", "/sell/account/v1/payment_policy?marketplace_id=EBAY_US"),
    ebay<{ returnPolicies?: Array<{ returnPolicyId: string }> }>(ctx, "GET", "/sell/account/v1/return_policy?marketplace_id=EBAY_US"),
  ]);
  const missing: string[] = [];
  if (!f.fulfillmentPolicies?.length) missing.push("Create a shipping policy in eBay Seller Hub → Business policies");
  if (!p.paymentPolicies?.length) missing.push("Create a payment policy in eBay Seller Hub → Business policies");
  if (!r.returnPolicies?.length) missing.push("Create a return policy in eBay Seller Hub → Business policies");
  if (missing.length) throw new MarketplaceError("eBay account setup incomplete", missing);
  return {
    fulfillmentPolicyId: f.fulfillmentPolicies![0].fulfillmentPolicyId,
    paymentPolicyId: p.paymentPolicies![0].paymentPolicyId,
    returnPolicyId: r.returnPolicies![0].returnPolicyId,
  };
}

async function locationKey(ctx: AdapterContext): Promise<string> {
  const locs = await ebay<{ locations?: Array<{ merchantLocationKey: string }> }>(ctx, "GET", "/sell/inventory/v1/location");
  const key = locs.locations?.[0]?.merchantLocationKey;
  if (!key) throw new MarketplaceError("eBay needs a ship-from location", ["Add an inventory location in eBay Seller Hub"]);
  return key;
}

function aspects(d: ListingDraft): Record<string, string[]> {
  const a: Record<string, string[]> = { Brand: [d.brand || "Unbranded"] };
  if (d.size) a.Size = [d.size];
  if (d.color) a.Color = [d.color];
  if (d.material) a.Material = [d.material];
  const dept = { women: "Women", men: "Men", kids: "Unisex Kids", unisex: "Unisex Adults" }[d.gender.toLowerCase()];
  if (dept) a.Department = [dept];
  const sub = d.canonicalCategory.split(">").pop()?.trim();
  if (sub) a.Type = [sub];
  // Extra item specifics from the listing (Style Code, Product Line, ...); the fields above win.
  for (const s of d.itemSpecifics) if (s.name && s.value && !a[s.name]) a[s.name] = [s.value];
  return a;
}

export const ebayAdapter: MarketplaceAdapter = {
  id: "ebay",
  validate(d) {
    const errs = commonValidation(d);
    if (d.priceCents > 0 && d.priceCents < (MIN_PRICE_CENTS.ebay ?? 0)) errs.push("eBay minimum price is $0.99");
    if (d.photoUrls.some((u) => !u.startsWith("https://"))) errs.push("eBay needs public https photo links: set APP_URL to your deployed https address");
    return errs;
  },
  async publish(ctx, d) {
    const errs = this.validate(d);
    if (errs.length) throw new MarketplaceError("eBay listing is missing information", errs);
    const sku = encodeURIComponent(d.sku);
    await ebay(ctx, "PUT", `/sell/inventory/v1/inventory_item/${sku}`, {
      availability: { shipToLocationAvailability: { quantity: 1 } },
      condition: d.condition,
      product: { title: d.title, description: d.description, aspects: aspects(d), imageUrls: d.photoUrls },
      ...(d.weightOz ? { packageWeightAndSize: { weight: { value: d.weightOz, unit: "OUNCE" } } } : {}),
    });
    const [categoryId, policies, merchantLocationKey] = await Promise.all([suggestCategoryId(ctx, d), listingPolicies(ctx), locationKey(ctx)]);
    const offerBody = {
      sku: d.sku,
      marketplaceId: "EBAY_US",
      format: "FIXED_PRICE",
      availableQuantity: 1,
      categoryId,
      listingDescription: d.description.replace(/\n/g, "<br>"),
      listingPolicies: policies,
      merchantLocationKey,
      pricingSummary: { price: { value: (d.priceCents / 100).toFixed(2), currency: "USD" } },
    };
    const existing = await ebay<{ offers?: Array<{ offerId: string }> }>(ctx, "GET", `/sell/inventory/v1/offer?sku=${sku}`).catch(() => ({ offers: [] }));
    let offerId = existing.offers?.[0]?.offerId;
    if (offerId) await ebay(ctx, "PUT", `/sell/inventory/v1/offer/${offerId}`, offerBody);
    else offerId = (await ebay<{ offerId: string }>(ctx, "POST", "/sell/inventory/v1/offer", offerBody)).offerId;
    const pub = await ebay<{ listingId: string }>(ctx, "POST", `/sell/inventory/v1/offer/${offerId}/publish`);
    // externalId keeps both: the offer (needed to withdraw) and the public listing id.
    return { externalId: `${offerId}|${pub.listingId}`, url: itemUrl(pub.listingId) };
  },
  async update(ctx, externalId, d) {
    const [offerId] = externalId.split("|");
    await ebay(ctx, "PUT", `/sell/inventory/v1/inventory_item/${encodeURIComponent(d.sku)}`, {
      availability: { shipToLocationAvailability: { quantity: 1 } },
      condition: d.condition,
      product: { title: d.title, description: d.description, aspects: aspects(d), imageUrls: d.photoUrls },
    });
    const offer = await ebay<Record<string, unknown>>(ctx, "GET", `/sell/inventory/v1/offer/${offerId}`);
    await ebay(ctx, "PUT", `/sell/inventory/v1/offer/${offerId}`, {
      ...offer,
      pricingSummary: { price: { value: (d.priceCents / 100).toFixed(2), currency: "USD" } },
    });
  },
  async delist(ctx, externalId) {
    const [offerId] = externalId.split("|");
    await ebay(ctx, "POST", `/sell/inventory/v1/offer/${offerId}/withdraw`);
  },
  async fetchSales(ctx, since) {
    type Order = {
      orderId: string;
      creationDate: string;
      buyer?: { username?: string };
      totalMarketplaceFee?: { value: string };
      lineItems: Array<{ sku?: string; legacyItemId?: string; lineItemCost: { value: string } }>;
    };
    const filter = encodeURIComponent(`creationdate:[${since.toISOString()}..]`);
    const res = await ebay<{ orders?: Order[] }>(ctx, "GET", `/sell/fulfillment/v1/order?filter=${filter}&limit=200`);
    const out: RemoteSale[] = [];
    for (const o of res.orders ?? []) {
      const fee = o.totalMarketplaceFee ? Math.round(Number(o.totalMarketplaceFee.value) * 100) : null;
      for (const li of o.lineItems) {
        out.push({
          externalListingId: li.legacyItemId ?? null,
          sku: li.sku ?? null,
          orderId: o.orderId,
          grossCents: Math.round(Number(li.lineItemCost.value) * 100),
          feesCents: o.lineItems.length === 1 ? fee : null,
          buyer: o.buyer?.username ?? null,
          soldAt: new Date(o.creationDate),
        });
      }
    }
    return out;
  },
};

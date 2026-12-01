import { commonValidation } from "../draft";
import type { MarketplaceAdapter, RemoteSale } from "../types";
import { MarketplaceError } from "../types";

// Shopify Admin GraphQL API, using a custom-app Admin API access token
// (Shopify admin → Settings → Apps → Develop apps). Scopes needed:
// write_products, read_orders.

const VERSION = () => process.env.SHOPIFY_API_VERSION || "2025-10";

async function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const domain = process.env.SHOPIFY_STORE_DOMAIN;
  const token = process.env.SHOPIFY_ADMIN_TOKEN;
  if (!domain || !token) throw new MarketplaceError("Shopify is not configured (SHOPIFY_STORE_DOMAIN / SHOPIFY_ADMIN_TOKEN)");
  const res = await fetch(`https://${domain}/admin/api/${VERSION()}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
    body: JSON.stringify({ query, variables }),
  });
  const json = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
  if (!res.ok || json.errors?.length) {
    throw new MarketplaceError(`Shopify request failed (${res.status})`, (json.errors ?? []).map((e) => e.message), res.status >= 500 || res.status === 429);
  }
  return json.data as T;
}

type UserError = { field?: string[]; message: string };
function check(errors: UserError[] | undefined, what: string) {
  if (errors?.length) throw new MarketplaceError(`Shopify ${what} failed`, errors.map((e) => e.message));
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const shopifyAdapter: MarketplaceAdapter = {
  id: "shopify",
  validate: (d) => commonValidation(d),
  async publish(_ctx, d) {
    const errs = this.validate(d);
    if (errs.length) throw new MarketplaceError("Shopify listing is missing information", errs);
    const created = await gql<{
      productCreate: { product: { id: string; handle: string; variants: { nodes: Array<{ id: string }> } } | null; userErrors: UserError[] };
    }>(
      `mutation($product: ProductCreateInput!, $media: [CreateMediaInput!]) {
        productCreate(product: $product, media: $media) {
          product { id handle variants(first: 1) { nodes { id } } }
          userErrors { field message }
        }
      }`,
      {
        product: {
          title: d.title,
          descriptionHtml: esc(d.description).replace(/\n/g, "<br>"),
          vendor: d.brand || undefined,
          productType: d.canonicalCategory.split(">").pop()?.trim(),
          tags: d.tags,
          status: "ACTIVE",
        },
        media: d.photoUrls.map((u) => ({ originalSource: u, mediaContentType: "IMAGE" })),
      },
    );
    check(created.productCreate.userErrors, "product create");
    const product = created.productCreate.product!;
    const variantId = product.variants.nodes[0]?.id;
    if (variantId) {
      const upd = await gql<{ productVariantsBulkUpdate: { userErrors: UserError[] } }>(
        `mutation($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
          productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { field message } }
        }`,
        { productId: product.id, variants: [{ id: variantId, price: (d.priceCents / 100).toFixed(2), inventoryItem: { sku: d.sku } }] },
      );
      check(upd.productVariantsBulkUpdate.userErrors, "price update");
    }
    return { externalId: product.id, url: `https://${process.env.SHOPIFY_STORE_DOMAIN}/products/${product.handle}` };
  },
  async delist(_ctx, externalId) {
    const r = await gql<{ productUpdate: { userErrors: UserError[] } }>(
      `mutation($product: ProductUpdateInput!) { productUpdate(product: $product) { userErrors { field message } } }`,
      { product: { id: externalId, status: "DRAFT" } },
    );
    check(r.productUpdate.userErrors, "delist");
  },
  async fetchSales(_ctx, since) {
    type Order = {
      id: string;
      createdAt: string;
      lineItems: { nodes: Array<{ sku: string | null; product: { id: string } | null; originalTotalSet: { shopMoney: { amount: string } } }> };
    };
    const data = await gql<{ orders: { nodes: Order[] } }>(
      `query($q: String!) { orders(first: 100, query: $q) { nodes {
        id createdAt
        lineItems(first: 20) { nodes { sku product { id } originalTotalSet { shopMoney { amount } } } }
      } } }`,
      { q: `created_at:>=${since.toISOString()}` },
    );
    const out: RemoteSale[] = [];
    for (const o of data.orders.nodes) {
      for (const li of o.lineItems.nodes) {
        out.push({
          externalListingId: li.product?.id ?? null,
          sku: li.sku,
          orderId: o.id,
          grossCents: Math.round(Number(li.originalTotalSet.shopMoney.amount) * 100),
          feesCents: null,
          buyer: null,
          soldAt: new Date(o.createdAt),
        });
      }
    }
    return out;
  },
};

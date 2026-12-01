import { commonValidation } from "./draft";
import { createMockAdapter } from "./adapters/mock";
import { ebayAdapter } from "./adapters/ebay";
import { shopifyAdapter } from "./adapters/shopify";
import { MARKETPLACES, type ConnectionMode, type MarketplaceId } from "./registry";
import type { ListingDraft, MarketplaceAdapter } from "./types";

const extra: Partial<Record<MarketplaceId, (d: ListingDraft) => string[]>> = {
  poshmark: (d) => (d.brand ? [] : ["Brand is required on Poshmark"]),
  grailed: (d) => (d.brand ? [] : ["Brand (designer) is required on Grailed"]),
  vestiaire: (d) => (d.brand ? [] : ["Designer is required on Vestiaire Collective"]),
};

/** The adapter that actually does the work for a connection's mode. */
export function getAdapter(id: MarketplaceId, mode: ConnectionMode): MarketplaceAdapter {
  if (mode === "api") {
    if (id === "ebay") return ebayAdapter;
    if (id === "shopify") return shopifyAdapter;
  }
  return createMockAdapter(id, extra[id]);
}

/** Validation used before queueing extension/assisted work (no adapter call happens). */
export function validateFor(id: MarketplaceId, d: ListingDraft): string[] {
  if (!MARKETPLACES[id].listsItems) return commonValidation(d);
  return createMockAdapter(id, extra[id]).validate(d);
}

export * from "./registry";
export * from "./types";
export { buildDraft } from "./draft";

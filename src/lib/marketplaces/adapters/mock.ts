import { randomBytes } from "node:crypto";
import { commonValidation, MIN_PRICE_CENTS } from "../draft";
import { MARKETPLACES, type MarketplaceId } from "../registry";
import type { ListingDraft, MarketplaceAdapter } from "../types";
import { MarketplaceError } from "../types";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Simulated marketplace. Behaves like the real thing (validation, delays,
 * listing IDs, delisting) so the whole workflow can be exercised without
 * posting anything. Sales are simulated from the item page ("Simulate sale").
 */
export function createMockAdapter(id: MarketplaceId, extraValidation?: (d: ListingDraft) => string[]): MarketplaceAdapter {
  return {
    id,
    validate(d) {
      const errs = commonValidation(d);
      const min = MIN_PRICE_CENTS[id];
      if (min && d.priceCents > 0 && d.priceCents < min) errs.push(`${MARKETPLACES[id].name} minimum price is $${(min / 100).toFixed(2)}`);
      return [...errs, ...(extraValidation?.(d) ?? [])];
    },
    async publish(_ctx, d) {
      const errs = this.validate(d);
      if (errs.length) throw new MarketplaceError(`${MARKETPLACES[id].name} rejected the listing`, errs);
      await sleep(250 + Math.random() * 400);
      const externalId = `mock_${id}_${randomBytes(5).toString("hex")}`;
      return { externalId, url: null };
    },
    async update() {
      await sleep(150);
    },
    async delist() {
      await sleep(200 + Math.random() * 300);
    },
    async fetchSales() {
      return [];
    },
  };
}

import type { MarketplaceConnection } from "@/db/schema";
import type { MarketplaceId } from "./registry";

/** Everything a marketplace needs to create one listing, already mapped for that marketplace. */
export type ListingDraft = {
  marketplace: MarketplaceId;
  itemId: string;
  sku: string;
  title: string;
  description: string;
  priceCents: number;
  brand: string;
  category: string; // marketplace-specific path (best effort)
  canonicalCategory: string;
  gender: string;
  size: string;
  color: string;
  material: string;
  condition: string; // marketplace-specific condition value
  canonicalCondition: string;
  tags: string[];
  measurements: Record<string, string>;
  photoUrls: string[]; // public signed URLs
  photoKeys: string[];
  weightOz: number | null;
  styleCode: string; // "" when unknown
  retailPriceCents: number | null;
  itemSpecifics: { name: string; value: string }[]; // eBay item specifics (empty elsewhere)
};

export type PublishResult = { externalId: string; url: string | null };

export type RemoteSale = {
  externalListingId: string | null;
  sku: string | null;
  orderId: string;
  grossCents: number;
  feesCents: number | null;
  buyer: string | null;
  soldAt: Date;
};

export type AdapterContext = {
  userId: string;
  connection: MarketplaceConnection;
};

export interface MarketplaceAdapter {
  id: MarketplaceId;
  /** Human-readable list of problems that would make the marketplace reject the listing. */
  validate(draft: ListingDraft): string[];
  publish(ctx: AdapterContext, draft: ListingDraft): Promise<PublishResult>;
  update?(ctx: AdapterContext, externalId: string, draft: ListingDraft): Promise<void>;
  delist(ctx: AdapterContext, externalId: string): Promise<void>;
  fetchSales?(ctx: AdapterContext, since: Date): Promise<RemoteSale[]>;
  importListings?(ctx: AdapterContext): Promise<Array<Partial<ListingDraft> & { externalId: string; url: string | null }>>;
}

export class MarketplaceError extends Error {
  constructor(
    message: string,
    public readonly fieldErrors: string[] = [],
    public readonly retryable = false,
  ) {
    super(message);
  }
}

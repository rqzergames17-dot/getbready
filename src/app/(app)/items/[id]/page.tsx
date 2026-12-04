import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { ChevronLeft, ExternalLink } from "lucide-react";
import { compsLinks, compsQuery } from "@/lib/marketplaces/comps";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { fileUrl } from "@/lib/storage";
import { ensureConnections } from "@/lib/services/connections";
import {
  DEFAULT_CROSSLIST,
  marketplaceRank,
  MARKETPLACES,
  ebayAuthenticityHint,
  estimateFeesCents,
  isMarketplaceId,
  type MarketplaceId,
} from "@/lib/marketplaces/registry";
import { applyPriceRules } from "@/lib/marketplaces/mapping";
import { Payouts, type PayoutRow } from "./payouts";
import { formatCents, netProfitCents, roiPercent } from "@/lib/money";
import { StatusBadge } from "@/components/ui";
import { PhotoManager } from "./photos";
import { ItemForm } from "./form";
import { ListingsPanel } from "./listings";
import { ClaudeAppHelper } from "./claude-app";
import { aiConfigured } from "@/lib/ai/listing";

export default async function ItemPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const isNew = (await searchParams).new === "1";
  const [item] = await db
    .select()
    .from(schema.inventoryItems)
    .where(and(eq(schema.inventoryItems.id, id), eq(schema.inventoryItems.userId, user.id)));
  if (!item) notFound();

  const [photos, listings, conns, sales, activity] = await Promise.all([
    db.select().from(schema.itemPhotos).where(eq(schema.itemPhotos.itemId, id)).orderBy(schema.itemPhotos.position),
    db.select().from(schema.platformListings).where(eq(schema.platformListings.itemId, id)),
    ensureConnections(user.id),
    db.select().from(schema.sales).where(eq(schema.sales.itemId, id)),
    db.select().from(schema.activityLog).where(eq(schema.activityLog.itemId, id)).orderBy(desc(schema.activityLog.createdAt)).limit(15),
  ]);

  const sale = sales[0];
  const aiReady = aiConfigured();
  const photoUrls = photos.map((p) => fileUrl(p.cleanedPath ?? p.path));
  const markets = conns
    .filter((c) => isMarketplaceId(c.marketplace) && MARKETPLACES[c.marketplace].listsItems)
    .sort((a, b) => marketplaceRank(a.marketplace) - marketplaceRank(b.marketplace))
    .map((c) => ({ id: c.marketplace, mode: c.mode, connected: c.status === "connected" }));

  // Net payout per marketplace: the default picks, Grailed and eBay for comparison, plus anywhere it's listed.
  const payoutMarkets = [...new Set<string>([...DEFAULT_CROSSLIST, "grailed", "ebay", ...listings.map((l) => l.marketplace)])]
    .filter((m): m is MarketplaceId => isMarketplaceId(m) && MARKETPLACES[m].listsItems)
    .sort((a, b) => marketplaceRank(a) - marketplaceRank(b));
  const payoutRows: PayoutRow[] = item.priceCents
    ? payoutMarkets.map((m) => {
        const settings = conns.find((c) => c.marketplace === m)?.settings ?? {};
        const list = applyPriceRules(item.priceCents!, settings);
        const fees = estimateFeesCents(m, list);
        const floor = item.floorPriceCents;
        const floorNet = floor ? floor - estimateFeesCents(m, floor) : null;
        return {
          marketplace: m,
          name: MARKETPLACES[m].name,
          listCents: list,
          feesCents: fees,
          netCents: list - fees,
          profitCents: list - fees - item.costCents,
          floorNetCents: floorNet,
          floorProfitCents: floorNet == null ? null : floorNet - item.costCents,
          verified: !!MARKETPLACES[m].fees.verifiedAt,
          hint: m === "ebay" ? ebayAuthenticityHint(item.brand, item.gender, list) : null,
        };
      })
    : [];
  const verifiedAt = MARKETPLACES.grailed.fees.verifiedAt ?? "";
  const compsQ = compsQuery(item);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Link href="/inventory" className="btn btn-sm" aria-label="Back to inventory">
          <ChevronLeft size={18} />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="muted text-xs">{item.sku}{item.binLocation ? ` · Bin ${item.binLocation}` : ""}</div>
          <h1 className="truncate text-xl font-bold">{item.title || "Untitled item"}</h1>
        </div>
        <StatusBadge status={item.status} />
      </div>

      {isNew && (
        <div className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-900/30 dark:text-emerald-200">
          {item.aiGenerated
            ? "Listing drafted. Check the details, then crosslist below."
            : aiReady
              ? "Draft saved. Fill in the details, then crosslist below."
              : "Photos saved. Use “Write it with the Claude app” below to fill in the listing for free."}
          {Object.keys(item.aiConfidence).length > 0 && <> Double-check: <b>{Object.keys(item.aiConfidence).join(", ")}</b>.</>}
        </div>
      )}

      {sale && (
        <div className="card grid grid-cols-3 gap-2 p-4 text-center">
          <div>
            <div className="muted text-xs">Sold for</div>
            <div className="font-bold">{formatCents(sale.grossCents)}</div>
          </div>
          <div>
            <div className="muted text-xs">Net profit</div>
            <div className={`font-bold ${netProfitCents(sale) >= 0 ? "text-emerald-600" : "text-red-600"}`}>{formatCents(netProfitCents(sale))}</div>
          </div>
          <div>
            <div className="muted text-xs">ROI</div>
            <div className="font-bold">{roiPercent(sale) == null ? "—" : `${Math.round(roiPercent(sale)!)}%`}</div>
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
        <div className="flex min-w-0 flex-col gap-4">
          <PhotoManager
            aiReady={aiReady}
            itemId={item.id}
            photos={photos.map((p) => ({ id: p.id, url: fileUrl(p.cleanedPath ?? p.path), cleaned: !!p.cleanedPath }))}
          />
          {!aiReady && item.status !== "sold" && <ClaudeAppHelper itemId={item.id} photos={photoUrls} open={!item.aiGenerated} />}
          {/* key: remount the form when the listing is filled from outside, so it shows the new values */}
          <ItemForm key={item.updatedAt.toISOString()} item={item} />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          {payoutRows.length > 0 && item.status !== "sold" && (
            <Payouts rows={payoutRows} floorCents={item.floorPriceCents} costCents={item.costCents} verifiedAt={verifiedAt} />
          )}
          {compsQ && item.status !== "sold" && (
            <div className="card p-4">
              <h3 className="mb-1 font-bold">Check sold prices</h3>
              <p className="muted mb-2 truncate text-xs">Searching: {compsQ}</p>
              <div className="flex flex-wrap gap-2">
                {compsLinks(compsQ).map((l) => (
                  <a key={l.label} className="btn btn-sm" href={l.url} target="_blank" rel="noreferrer">
                    <ExternalLink size={14} /> {l.label}
                    {l.hint && <span className="muted text-[11px] font-normal">({l.hint})</span>}
                  </a>
                ))}
              </div>
              <p className="muted mt-2 text-xs">Write 3 sold prices + dates in Private notes, then set your price and &ldquo;Lowest you&apos;ll take&rdquo;.</p>
            </div>
          )}
          <ListingsPanel
            itemId={item.id}
            sold={item.status === "sold"}
            markets={markets}
            listings={listings.map((l) => ({
              marketplace: l.marketplace,
              status: l.status,
              url: l.url,
              priceCents: l.priceCents,
              errors: l.errors,
              likes: l.likes,
            }))}
          />
          {activity.length > 0 && (
            <div className="card p-4">
              <h3 className="mb-2 font-bold">History</h3>
              <ul className="flex flex-col gap-1.5 text-sm">
                {activity.map((a) => (
                  <li key={a.id} className={a.level === "error" ? "text-red-600" : ""}>
                    <span className="muted text-xs">{a.createdAt.toLocaleString()}</span>
                    <br />
                    {a.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

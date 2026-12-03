"use client";
import { useState } from "react";
import { estimateFeesCents, isMarketplaceId, type MarketplaceId } from "@/lib/marketplaces/registry";
import { counterOffer } from "@/lib/marketplaces/mapping";
import { formatCents, parseDollars } from "@/lib/money";
import { MarketDot } from "@/components/ui";

export type PayoutRow = {
  marketplace: string;
  name: string;
  listCents: number;
  feesCents: number;
  netCents: number;
  profitCents: number;
  floorNetCents: number | null;
  floorProfitCents: number | null;
  verified: boolean;
  hint: string | null;
};

const fmt = (c: number) => formatCents(c).replace(/\.00$/, "");

/**
 * What you'd actually get on each marketplace, and a quick "should I take this
 * offer?" check. Display only: nothing here talks to a marketplace.
 */
export function Payouts({
  rows,
  floorCents,
  costCents,
  verifiedAt,
}: {
  rows: PayoutRow[];
  floorCents: number | null;
  costCents: number;
  verifiedAt: string;
}) {
  const [offer, setOffer] = useState("");
  const [market, setMarket] = useState(rows[0]?.marketplace ?? "");
  const row = rows.find((r) => r.marketplace === market);
  const offerCents = parseDollars(offer);

  let verdict: { tone: "good" | "bad" | "muted"; text: string } | null = null;
  if (row && offerCents && offerCents > 0 && isMarketplaceId(row.marketplace)) {
    const net = offerCents - estimateFeesCents(row.marketplace as MarketplaceId, offerCents);
    const profit = net - costCents;
    if (floorCents == null) {
      verdict = { tone: "muted", text: `You'd net ~${fmt(net)} (profit ~${fmt(profit)}). Set “Lowest you'll take” to get a verdict.` };
    } else if (offerCents < floorCents) {
      verdict = { tone: "bad", text: `Below your floor. Counter at ${fmt(counterOffer(offerCents, row.listCents, floorCents))}.` };
    } else {
      verdict = { tone: "good", text: `Above your floor: you'd net ~${fmt(net)} (profit ~${fmt(profit)}).` };
    }
  }

  return (
    <div className="card p-4">
      <h3 className="mb-1 font-bold">What you&apos;d get</h3>
      <p className="muted mb-3 text-xs">At your list price, after marketplace fees and your cost.</p>
      <ul className="flex flex-col gap-2.5">
        {rows.map((r) => (
          <li key={r.marketplace} className="text-sm">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <MarketDot id={r.marketplace} label />
              <span className="muted">· list {fmt(r.listCents)} → fees ~{fmt(r.feesCents)} →</span>
              <span>
                you get <b className="tabular-nums">~{fmt(r.netCents)}</b>
              </span>
              <span className={r.profitCents >= 0 ? "text-emerald-600" : "text-red-600"}>· profit ~{fmt(r.profitCents)}</span>
            </div>
            {r.floorNetCents != null && floorCents != null && (
              <div className="muted pl-4 text-xs">
                at your floor {fmt(floorCents)}: you get ~{fmt(r.floorNetCents)}, profit ~{fmt(r.floorProfitCents ?? 0)}
              </div>
            )}
            {!r.verified && <div className="pl-4 text-xs text-amber-700 dark:text-amber-400">estimate, unverified</div>}
            {r.hint && <div className="pl-4 text-xs font-medium text-sky-700 dark:text-sky-400">{r.hint}</div>}
          </li>
        ))}
      </ul>
      <p className="muted mt-3 text-[11px] leading-snug">
        Fee estimates checked {verifiedAt}; eBay/Depop include an estimated 8% sales tax in the fee base. Shipping label not included. The real payout
        wins: fees stay editable on each sale.
      </p>

      <div className="mt-4 border-t border-[var(--border)] pt-3">
        <div className="label">Got an offer?</div>
        <div className="grid grid-cols-2 gap-2">
          <input
            className="input"
            inputMode="decimal"
            placeholder="$ offer"
            aria-label="Offer amount"
            value={offer}
            onChange={(e) => setOffer(e.target.value)}
          />
          <select className="input" aria-label="Marketplace" value={market} onChange={(e) => setMarket(e.target.value)}>
            {rows.map((r) => (
              <option key={r.marketplace} value={r.marketplace}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
        {verdict && (
          <p
            className={`mt-2 text-sm font-medium ${
              verdict.tone === "good" ? "text-emerald-700 dark:text-emerald-400" : verdict.tone === "bad" ? "text-red-700 dark:text-red-400" : "muted"
            }`}
          >
            {verdict.text}
          </p>
        )}
        <p className="muted mt-1 text-[11px]">Just a calculator: accept or counter in the marketplace&apos;s own app.</p>
      </div>
    </div>
  );
}

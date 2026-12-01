"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Plus, Trash2 } from "lucide-react";
import type { Sale } from "@/db/schema";
import { formatCents, netProfitCents, roiPercent } from "@/lib/money";
import { marketplaceName } from "@/lib/marketplaces/registry";
import { Empty, MarketDot, StatusBadge } from "@/components/ui";
import { ShipButton } from "@/components/ship-button";
import { deleteSaleAction, recordSaleAction, updateSaleAction } from "../actions";

type S = Omit<Sale, "saleDate" | "createdAt"> & { saleDate: string; createdAt: string; itemTitle: string | null };
const d = (c: number) => (c / 100).toFixed(2);

export function SalesList({ sales, items, markets }: { sales: S[]; items: Array<{ id: string; title: string; sku: string }>; markets: Array<{ id: string; name: string }> }) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [pending, start] = useTransition();

  return (
    <div className="flex flex-col gap-3">
      <button className="btn btn-primary self-start" onClick={() => setAdding((a) => !a)}>
        <Plus size={18} /> Record a sale
      </button>
      {adding && (
        <form
          className="card grid grid-cols-2 gap-3 p-4 sm:grid-cols-4"
          action={(fd) => start(async () => { await recordSaleAction(fd); setAdding(false); router.refresh(); })}
        >
          <div className="col-span-2">
            <label className="label">Item</label>
            <select name="itemId" className="input">
              <option value="">Not in inventory</option>
              {items.map((i) => (
                <option key={i.id} value={i.id}>{i.sku} · {i.title || "Untitled"}</option>
              ))}
            </select>
          </div>
          <div className="col-span-2">
            <label className="label">Marketplace</label>
            <select name="marketplace" className="input" required>
              {markets.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
              <option value="in_person">In person / cash</option>
            </select>
          </div>
          <div><label className="label">Sold for</label><input name="gross" className="input" inputMode="decimal" required /></div>
          <div><label className="label">Platform fees</label><input name="fee" className="input" inputMode="decimal" placeholder="auto estimate" /></div>
          <div><label className="label">Shipping label</label><input name="shipping" className="input" inputMode="decimal" placeholder="0" /></div>
          <div><label className="label">Date</label><input name="saleDate" type="date" className="input" defaultValue={new Date().toISOString().slice(0, 10)} /></div>
          <button className="btn btn-primary col-span-2 sm:col-span-4" disabled={pending}>Save sale</button>
        </form>
      )}

      {sales.length === 0 ? (
        <Empty title="No sales yet">Sales show up here automatically from eBay/Shopify and sale emails, or record them by hand.</Empty>
      ) : (
        <div className="card divide-y divide-[var(--border)]">
          {sales.map((s) => {
            const net = netProfitCents(s);
            const roi = roiPercent(s);
            return (
              <div key={s.id}>
                <button className="flex w-full items-center gap-3 p-3 text-left" onClick={() => setOpen(open === s.id ? null : s.id)}>
                  <MarketDot id={s.marketplace} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 truncate text-sm font-medium">
                      {s.needsReview && <AlertTriangle size={14} className="shrink-0 text-amber-500" />}
                      {s.itemTitle ?? "Unmatched sale"}
                    </div>
                    <div className="muted text-xs">
                      {marketplaceName(s.marketplace)} · {new Date(s.saleDate).toLocaleDateString()} {s.source !== "manual" && `· via ${s.source}`}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-semibold tabular-nums">{formatCents(s.grossCents)}</div>
                    <div className={`text-xs tabular-nums ${net >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                      {formatCents(net, { sign: true })}{roi != null && ` · ${Math.round(roi)}%`}
                    </div>
                  </div>
                </button>
                {open === s.id && (
                  <form
                    className="grid grid-cols-2 gap-3 px-3 pb-4 sm:grid-cols-4"
                    action={(fd) => start(async () => { await updateSaleAction(s.id, fd); setOpen(null); router.refresh(); })}
                  >
                    {s.needsReview && (
                      <div className="col-span-2 sm:col-span-4">
                        <label className="label">Match to item</label>
                        <select name="itemId" className="input" defaultValue={s.itemId ?? ""}>
                          <option value="">Not in inventory</option>
                          {items.map((i) => (
                            <option key={i.id} value={i.id}>{i.sku} · {i.title || "Untitled"}</option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div><label className="label">Sold for</label><input name="gross" className="input" defaultValue={d(s.grossCents)} inputMode="decimal" /></div>
                    <div><label className="label">Platform fees</label><input name="fee" className="input" defaultValue={d(s.platformFeeCents)} inputMode="decimal" /></div>
                    <div><label className="label">Shipping label</label><input name="shipping" className="input" defaultValue={d(s.shippingLabelCents)} inputMode="decimal" /></div>
                    <div><label className="label">Other fees</label><input name="otherFees" className="input" defaultValue={d(s.otherFeesCents)} inputMode="decimal" /></div>
                    <div><label className="label">Cost (COGS)</label><input name="cost" className="input" defaultValue={d(s.costCents)} inputMode="decimal" /></div>
                    <div>
                      <label className="label">Shipping</label>
                      <select name="shipStatus" className="input" defaultValue={s.shipStatus}>
                        <option value="pending">To ship</option>
                        <option value="shipped">Shipped</option>
                        <option value="delivered">Delivered</option>
                      </select>
                    </div>
                    <div className="col-span-2"><label className="label">Notes</label><input name="notes" className="input" defaultValue={s.notes} /></div>
                    <div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-4">
                      <button className="btn btn-primary" disabled={pending}>Save</button>
                      <ShipButton saleId={s.id} status={s.shipStatus} />
                      <StatusBadge status={s.shipStatus === "pending" ? "pending" : s.shipStatus} />
                      {s.itemId && <Link href={`/items/${s.itemId}`} className="btn btn-sm">View item</Link>}
                      <button
                        type="button"
                        className="btn btn-sm btn-danger ml-auto"
                        onClick={() => confirm("Delete this sale? The item goes back to unsold.") && start(async () => { await deleteSaleAction(s.id); router.refresh(); })}
                      >
                        <Trash2 size={14} /> Delete
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

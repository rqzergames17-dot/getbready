"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ClipboardCopy, ExternalLink, Rocket, Undo2, DollarSign, FlaskConical } from "lucide-react";
import { DEFAULT_CROSSLIST, MARKETPLACES, MODE_LABELS, isMarketplaceId, type ConnectionMode } from "@/lib/marketplaces/registry";
import { formatCents } from "@/lib/money";
import { MarketDot, StatusBadge } from "@/components/ui";
import {
  confirmDelistedAction,
  confirmListedAction,
  crosslistAction,
  delistAction,
  recordSaleAction,
  simulateSaleAction,
} from "../../actions";

type Market = { id: string; mode: string; connected: boolean };
type Listing = { marketplace: string; status: string; url: string | null; priceCents: number | null; errors: string[]; likes: number };

const name = (id: string) => (isMarketplaceId(id) ? MARKETPLACES[id].name : id);

export function ListingsPanel({ itemId, sold, markets, listings }: { itemId: string; sold: boolean; markets: Market[]; listings: Listing[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const byMarket = new Map(listings.map((l) => [l.marketplace, l]));
  const available = markets.filter((m) => !["active", "sold"].includes(byMarket.get(m.id)?.status ?? ""));
  const [pickedRaw, setPicked] = useState<string[]>(() => available.filter((m) => (DEFAULT_CROSSLIST as string[]).includes(m.id)).map((m) => m.id));
  // Drop marketplaces that went live since they were picked.
  const picked = pickedRaw.filter((id) => available.some((m) => m.id === id));
  const [saleFor, setSaleFor] = useState<string | null>(null);

  function act(fn: () => Promise<unknown>, done?: (r: unknown) => string | null) {
    setMsg(null);
    start(async () => {
      try {
        const r = await fn();
        setMsg(done?.(r) ?? null);
        router.refresh();
      } catch (e) {
        setMsg((e as Error).message);
      }
    });
  }

  const modeOf = (id: string) => (markets.find((m) => m.id === id)?.mode ?? "mock") as ConnectionMode;
  const rows = markets.filter((m) => byMarket.has(m.id));

  return (
    <div className="flex flex-col gap-4">
      {!sold && (
        <div className="card p-4">
          <h3 className="mb-1 font-bold">Crosslist</h3>
          <p className="muted mb-3 text-xs">Prices use each marketplace&apos;s markup rules from Settings.</p>
          <div className="flex flex-wrap gap-2">
            {available.map((m) => (
              <label
                key={m.id}
                className={`flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm font-medium ${
                  picked.includes(m.id) ? "border-crust-500 bg-crust-50 dark:bg-crust-900/30" : "border-app"
                }`}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={picked.includes(m.id)}
                  onChange={(e) => setPicked((p) => (e.target.checked ? [...p, m.id] : p.filter((x) => x !== m.id)))}
                />
                <MarketDot id={m.id} />
                {name(m.id)}
                {m.mode === "mock" && <span className="text-[10px] font-bold text-red-600">DEMO, won&apos;t post</span>}
              </label>
            ))}
          </div>
          <button
            className="btn btn-primary mt-3 w-full"
            disabled={pending || picked.length === 0}
            onClick={() =>
              act(
                () => crosslistAction([itemId], picked),
                (r) => {
                  const out = r as Awaited<ReturnType<typeof crosslistAction>>;
                  const c = (k: string) => out.filter((o) => o.result === k).length;
                  const parts = [
                    c("listed") && `${c("listed")} listed`,
                    c("queued_extension") && `${c("queued_extension")} sent to the extension`,
                    c("assisted") && `${c("assisted")} ready to paste`,
                    c("needs_info") && `${c("needs_info")} need more info`,
                    c("error") && `${c("error")} failed`,
                  ].filter(Boolean);
                  return parts.join(" · ") || "Nothing to do";
                },
              )
            }
          >
            <Rocket size={18} /> {pending ? "Working…" : `Crosslist to ${picked.length}`}
          </button>
        </div>
      )}

      {msg && <p className="rounded-xl bg-[var(--surface-2)] p-3 text-sm">{msg}</p>}

      {rows.length > 0 && (
        <div className="card divide-y divide-[var(--border)]">
          {rows.map((m) => {
            const l = byMarket.get(m.id)!;
            const mode = modeOf(m.id);
            const manualDelist = l.status === "needs_action" && l.errors.some((e) => /remove it|delist/i.test(e));
            return (
              <div key={m.id} className="flex flex-col gap-2 p-3">
                <div className="flex items-center gap-2">
                  <MarketDot id={m.id} label />
                  <span className="muted text-[11px]">{MODE_LABELS[mode].split(" (")[0]}</span>
                  <span className="ml-auto flex items-center gap-2">
                    {l.priceCents != null && <span className="text-sm font-semibold tabular-nums">{formatCents(l.priceCents)}</span>}
                    <StatusBadge status={l.status} />
                  </span>
                </div>
                {l.errors.length > 0 && (
                  <ul className="list-disc pl-5 text-xs text-red-600">
                    {l.errors.map((e, i) => (
                      <li key={i}>{e}</li>
                    ))}
                  </ul>
                )}
                {l.status === "pending" && mode === "extension" && (
                  <p className="muted text-xs">Queued. The extension will open {name(m.id)} and fill the form next time Chrome is open on your computer.</p>
                )}
                <div className="flex flex-wrap gap-2">
                  {l.url && (
                    <a className="btn btn-sm" href={l.url} target="_blank" rel="noreferrer">
                      <ExternalLink size={14} /> Open
                    </a>
                  )}
                  {(l.status === "pending" || manualDelist) && (mode === "assisted" || mode === "extension") && (
                    <Link className="btn btn-sm" href={`/assist/${itemId}/${m.id}`}>
                      <ClipboardCopy size={14} /> {manualDelist ? "Help me remove it" : "Copy & paste helper"}
                    </Link>
                  )}
                  {l.status === "pending" && (
                    <button
                      className="btn btn-sm"
                      disabled={pending}
                      onClick={() => {
                        const url = prompt(`Paste the ${name(m.id)} listing link (optional):`, "");
                        if (url !== null) act(() => confirmListedAction(itemId, m.id, url));
                      }}
                    >
                      <CheckCircle2 size={14} /> I posted it
                    </button>
                  )}
                  {manualDelist && (
                    <button className="btn btn-sm" disabled={pending} onClick={() => act(() => confirmDelistedAction(itemId, m.id))}>
                      <CheckCircle2 size={14} /> Done, it&apos;s removed
                    </button>
                  )}
                  {(l.status === "error" || (l.status === "needs_action" && !manualDelist)) && !sold && (
                    <button className="btn btn-sm" disabled={pending} onClick={() => act(() => crosslistAction([itemId], [m.id]), () => "Retried")}>
                      Retry
                    </button>
                  )}
                  {l.status === "active" && !sold && (
                    <>
                      <button className="btn btn-sm" disabled={pending} onClick={() => setSaleFor(saleFor === m.id ? null : m.id)}>
                        <DollarSign size={14} /> Sold here
                      </button>
                      {mode === "mock" && (
                        <button
                          className="btn btn-sm"
                          disabled={pending}
                          title="Pretend this sold, to see auto-delist work"
                          onClick={() =>
                            act(
                              () => simulateSaleAction(itemId, m.id),
                              (r) => {
                                const res = r as Awaited<ReturnType<typeof simulateSaleAction>>;
                                return `Demo sale recorded. Delisted: ${res.delisted.join(", ") || "none"}${
                                  res.needsManualDelist.length ? `. Remove by hand: ${res.needsManualDelist.join(", ")}` : ""
                                }`;
                              },
                            )
                          }
                        >
                          <FlaskConical size={14} /> Simulate sale
                        </button>
                      )}
                      <button
                        className="btn btn-sm"
                        disabled={pending}
                        onClick={() => confirm(`Take it down from ${name(m.id)}?`) && act(() => delistAction(itemId, m.id))}
                      >
                        <Undo2 size={14} /> Delist
                      </button>
                    </>
                  )}
                </div>
                {saleFor === m.id && (
                  <form
                    className="mt-1 grid grid-cols-3 gap-2"
                    action={(fd) => act(() => recordSaleAction(fd), () => "Sale recorded. Other listings are being taken down.")}
                  >
                    <input type="hidden" name="itemId" value={itemId} />
                    <input type="hidden" name="marketplace" value={m.id} />
                    <div>
                      <label className="label">Sold for</label>
                      <input name="gross" className="input" inputMode="decimal" defaultValue={l.priceCents ? (l.priceCents / 100).toFixed(2) : ""} required />
                    </div>
                    <div>
                      <label className="label">Fees</label>
                      <input name="fee" className="input" inputMode="decimal" placeholder="auto" />
                    </div>
                    <div>
                      <label className="label">Label cost</label>
                      <input name="shipping" className="input" inputMode="decimal" placeholder="0" />
                    </div>
                    <button className="btn btn-primary col-span-3" disabled={pending}>
                      Record sale &amp; delist everywhere else
                    </button>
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

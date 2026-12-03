"use client";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckSquare, Rocket, Sparkles, Square, Tag, Trash2, Archive, X } from "lucide-react";
import { DEFAULT_CROSSLIST, MARKETPLACES, isMarketplaceId } from "@/lib/marketplaces/registry";
import { formatCents, parseDollars } from "@/lib/money";
import { postJson } from "@/lib/client/resize";
import { Empty, MarketDot, StatusBadge } from "@/components/ui";
import { bulkEditAction, crosslistAction } from "../actions";

export type Row = {
  id: string;
  sku: string;
  title: string;
  brand: string;
  size: string;
  status: string;
  priceCents: number | null;
  costCents: number;
  binLocation: string;
  createdAt: string;
  cover: string | null;
  markets: string[];
  problems: number;
};

type Market = { id: string; mode: string };

export function InventoryView({ rows, markets, aiReady }: { rows: Row[]; markets: Market[]; aiReady: boolean }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectMode, setSelectMode] = useState(false);
  const [pending, start] = useTransition();
  const [panel, setPanel] = useState<"crosslist" | "edit" | null>(null);
  const [picked, setPicked] = useState<string[]>(() => [...DEFAULT_CROSSLIST]);
  const [msg, setMsg] = useState<string | null>(null);
  const [pricePct, setPricePct] = useState("");
  const [bin, setBin] = useState("");
  const [cost, setCost] = useState("");

  const allSelected = rows.length > 0 && selected.size === rows.length;
  const ids = useMemo(() => [...selected], [selected]);

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  function run(label: string, fn: () => Promise<string>) {
    setMsg(label);
    start(async () => {
      try {
        setMsg(await fn());
        setSelected(new Set());
        setPanel(null);
        router.refresh();
      } catch (e) {
        setMsg((e as Error).message);
      }
    });
  }

  if (rows.length === 0) {
    return (
      <Empty title="Nothing here yet">
        Tap <b>+</b> to snap a photo and list your first item.
      </Empty>
    );
  }

  const actionBar = (selectMode || selected.size > 0) && (
    <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 border-t border-app p-3 md:sticky md:bottom-4 md:mt-4 md:rounded-2xl md:border" style={{ background: "var(--surface)" }}>
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{selected.size} selected</span>
        <button className="btn btn-sm btn-primary" disabled={!selected.size || pending} onClick={() => setPanel(panel === "crosslist" ? null : "crosslist")}>
          <Rocket size={16} /> Crosslist
        </button>
        {aiReady && (
          <button
            className="btn btn-sm"
            disabled={!selected.size || pending}
            onClick={() =>
              run(`Generating ${ids.length} listings…`, async () => {
                const r = await postJson<{ results: Array<{ ok: boolean }> }>("/api/items/bulk-generate", { ids });
                const ok = r.results.filter((x) => x.ok).length;
                return `AI filled ${ok}/${ids.length} items (empty fields only)`;
              })
            }
          >
            <Sparkles size={16} /> AI fill
          </button>
        )}
        <button className="btn btn-sm" disabled={!selected.size || pending} onClick={() => setPanel(panel === "edit" ? null : "edit")}>
          <Tag size={16} /> Edit
        </button>
        <button
          className="btn btn-sm btn-danger"
          disabled={!selected.size || pending}
          onClick={() => confirm(`Delete ${selected.size} items? This can't be undone.`) && run("Deleting…", async () => (await bulkEditAction(ids, { deleteItems: true }), "Deleted"))}
        >
          <Trash2 size={16} />
        </button>
        <button className="btn btn-sm ml-auto" onClick={() => { setSelected(new Set()); setSelectMode(false); setPanel(null); }} aria-label="Cancel selection">
          <X size={16} />
        </button>
      </div>
      {panel === "crosslist" && (
        <div className="mx-auto mt-3 max-w-6xl">
          <div className="flex flex-wrap gap-2">
            {markets.map((m) => (
              <label key={m.id} className={`flex min-h-[36px] items-center gap-2 rounded-xl border px-3 text-sm ${picked.includes(m.id) ? "border-crust-500 bg-crust-50 dark:bg-crust-900/30" : "border-app"}`}>
                <input type="checkbox" className="sr-only" checked={picked.includes(m.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, m.id] : p.filter((x) => x !== m.id)))} />
                <MarketDot id={m.id} /> {isMarketplaceId(m.id) ? MARKETPLACES[m.id].name : m.id}
              </label>
            ))}
          </div>
          <button
            className="btn btn-primary mt-2 w-full"
            disabled={pending || !picked.length}
            onClick={() =>
              run(`Crosslisting ${ids.length} items…`, async () => {
                const out = await crosslistAction(ids, picked);
                const c = (k: string) => out.filter((o) => o.result === k).length;
                return [
                  `${c("listed")} listed`,
                  `${c("queued_extension")} sent to extension`,
                  `${c("assisted")} ready to paste`,
                  `${c("needs_info")} need info`,
                  `${c("error")} failed`,
                ].join(" · ");
              })
            }
          >
            Crosslist {ids.length} items to {picked.length} marketplaces
          </button>
        </div>
      )}
      {panel === "edit" && (
        <div className="mx-auto mt-3 grid max-w-6xl grid-cols-3 gap-2">
          <input className="input" placeholder="Price ± %" inputMode="decimal" value={pricePct} onChange={(e) => setPricePct(e.target.value)} />
          <input className="input" placeholder="Bin" value={bin} onChange={(e) => setBin(e.target.value)} />
          <input className="input" placeholder="Cost each $" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} />
          <button
            className="btn btn-primary col-span-3"
            disabled={pending}
            onClick={() =>
              run("Updating…", async () => {
                const r = await bulkEditAction(ids, {
                  pricePercent: pricePct ? Number(pricePct) : undefined,
                  binLocation: bin || undefined,
                  costCents: cost ? (parseDollars(cost) ?? undefined) : undefined,
                });
                return `Updated ${r.updated} items`;
              })
            }
          >
            Apply to {ids.length} items
          </button>
        </div>
      )}
      {msg && <p className="mx-auto mt-2 max-w-6xl text-sm">{msg}</p>}
    </div>
  );

  return (
    <>
      {/* Phone: cards */}
      <div className="md:hidden">
        <div className="mb-2 flex justify-end">
          <button className="btn btn-sm" onClick={() => setSelectMode((s) => !s)}>
            {selectMode ? "Done" : "Select"}
          </button>
        </div>
        <div className="flex flex-col gap-2">
          {rows.map((r) => {
            const body = (
              <>
                <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl surface-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {r.cover && <img src={r.cover} alt="" className="h-full w-full object-cover" loading="lazy" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{r.title || "Untitled"}</div>
                  <div className="muted truncate text-xs">{[r.brand, r.size && `Size ${r.size}`, r.sku].filter(Boolean).join(" · ")}</div>
                  <div className="mt-1 flex items-center gap-1.5">
                    <StatusBadge status={r.status} />
                    {r.markets.map((m) => <MarketDot key={m} id={m} />)}
                  </div>
                </div>
                <div className="text-right text-sm font-bold tabular-nums">{formatCents(r.priceCents)}</div>
              </>
            );
            return selectMode ? (
              <button key={r.id} onClick={() => toggle(r.id)} className={`card flex items-center gap-3 p-2 text-left ${selected.has(r.id) ? "ring-2 ring-crust-500" : ""}`}>
                {selected.has(r.id) ? <CheckSquare className="shrink-0 text-crust-600" size={20} /> : <Square className="muted shrink-0" size={20} />}
                {body}
              </button>
            ) : (
              <Link key={r.id} href={`/items/${r.id}`} className="card flex items-center gap-3 p-2">{body}</Link>
            );
          })}
        </div>
      </div>

      {/* Desktop: power table */}
      <div className="card hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead className="muted text-left text-xs uppercase">
            <tr className="border-b border-app">
              <th className="p-3">
                <button onClick={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))} aria-label="Select all">
                  {allSelected ? <CheckSquare size={18} className="text-crust-600" /> : <Square size={18} />}
                </button>
              </th>
              <th className="p-3">Item</th>
              <th className="p-3">SKU</th>
              <th className="p-3">Bin</th>
              <th className="p-3">Status</th>
              <th className="p-3">Live on</th>
              <th className="p-3 text-right">Price</th>
              <th className="p-3 text-right">Cost</th>
              <th className="p-3">Added</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={`border-b border-app last:border-0 hover:bg-[var(--surface-2)] ${selected.has(r.id) ? "bg-crust-50 dark:bg-crust-900/20" : ""}`}>
                <td className="p-3">
                  <button onClick={() => toggle(r.id)} aria-label={`Select ${r.title}`}>
                    {selected.has(r.id) ? <CheckSquare size={18} className="text-crust-600" /> : <Square size={18} />}
                  </button>
                </td>
                <td className="p-3">
                  <Link href={`/items/${r.id}`} className="flex items-center gap-3">
                    <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg surface-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {r.cover && <img src={r.cover} alt="" className="h-full w-full object-cover" loading="lazy" />}
                    </div>
                    <div className="min-w-0">
                      <div className="max-w-xs truncate font-medium">{r.title || "Untitled"}</div>
                      <div className="muted text-xs">{[r.brand, r.size].filter(Boolean).join(" · ")}</div>
                    </div>
                  </Link>
                </td>
                <td className="p-3 font-mono text-xs">{r.sku}</td>
                <td className="p-3">{r.binLocation || <span className="muted">—</span>}</td>
                <td className="p-3">
                  <StatusBadge status={r.status} />
                  {r.problems > 0 && <span className="ml-1 text-xs text-red-600">({r.problems})</span>}
                </td>
                <td className="p-3">
                  <div className="flex gap-1">{r.markets.map((m) => <MarketDot key={m} id={m} />)}</div>
                </td>
                <td className="p-3 text-right tabular-nums">{formatCents(r.priceCents)}</td>
                <td className="p-3 text-right tabular-nums">{formatCents(r.costCents)}</td>
                <td className="muted p-3 text-xs">{new Date(r.createdAt).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {actionBar}
      {!selectMode && selected.size === 0 && (
        <p className="muted mt-3 hidden text-xs md:block">
          <Archive size={12} className="inline" /> Tick items to bulk crosslist, AI-fill, re-price, or move bins.
        </p>
      )}
    </>
  );
}

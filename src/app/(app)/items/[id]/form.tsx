"use client";
import { useState, useTransition } from "react";
import { Plus, Save, Trash2, X } from "lucide-react";
import type { InventoryItem } from "@/db/schema";
import { CATEGORY_TREE, CONDITIONS, CONDITION_LABELS, GENDERS, buildCategory, parseCategory, starterMeasurements } from "@/lib/marketplaces/mapping";
import { MARKETPLACES, MARKETPLACE_IDS } from "@/lib/marketplaces/registry";
import { saveItem, deleteItem } from "../../actions";

const dollars = (c: number | null) => (c == null ? "" : (c / 100).toFixed(2));
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function ItemForm({ item }: { item: InventoryItem }) {
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);
  const parsed = parseCategory(item.category);
  const [gender, setGender] = useState(item.gender || parsed.gender.toLowerCase());
  const [top, setTop] = useState(parsed.top);
  const [sub, setSub] = useState(parsed.sub);
  const [rows, setRows] = useState<[string, string][]>(() => {
    const e = Object.entries(item.measurements);
    return e.length ? e : starterMeasurements(parsed.top, parsed.sub).map((n) => [n, ""]);
  });
  const [title, setTitle] = useState(item.title);
  const copy = item.platformCopy ?? {};
  const [ebayTitle, setEbayTitle] = useState(copy.ebayTitle ?? "");
  const low = item.aiConfidence;

  // While no measurement has a value yet, switching the category swaps the starter rows.
  function changeCategory(nextTop: string, nextSub: string) {
    setTop(nextTop);
    setSub(nextSub);
    if (rows.every(([, v]) => !v.trim())) setRows(starterMeasurements(nextTop, nextSub).map((n) => [n, ""]));
  }
  const setRow = (i: number, j: 0 | 1, v: string) =>
    setRows((r) => r.map((row, k) => (k === i ? ((j === 0 ? [v, row[1]] : [row[0], v]) as [string, string]) : row)));

  const flag = (f: string) => (low[f] != null ? "ring-2 ring-amber-400" : "");

  return (
    <form
      action={(fd) =>
        start(async () => {
          await saveItem(item.id, fd);
          setSaved(true);
          setTimeout(() => setSaved(false), 2000);
        })
      }
      className="card flex flex-col gap-4 p-4"
    >
      <input type="hidden" name="category" value={buildCategory(cap(gender), top, sub)} />
      <input type="hidden" name="gender" value={gender} />

      <div>
        <label className="label" htmlFor="title">Title <span className="font-normal">({title.length}/80)</span></label>
        <input id="title" name="title" className={`input ${flag("title")}`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={255} />
      </div>

      <div>
        <label className="label" htmlFor="description">Description</label>
        <textarea id="description" name="description" className="input" defaultValue={item.description} rows={8} />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div>
          <label className="label" htmlFor="brand">Brand</label>
          <input id="brand" name="brand" className={`input ${flag("brand")}`} defaultValue={item.brand} />
        </div>
        <div>
          <label className="label" htmlFor="size">Size</label>
          <input id="size" name="size" className={`input ${flag("size")}`} defaultValue={item.size} />
        </div>
        <div>
          <label className="label" htmlFor="condition">Condition</label>
          <select id="condition" name="condition" className={`input ${flag("condition")}`} defaultValue={item.condition}>
            <option value="">Pick one</option>
            {CONDITIONS.map((c) => (
              <option key={c} value={c}>{CONDITION_LABELS[c]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">Department</label>
          <select className="input" value={gender} onChange={(e) => setGender(e.target.value)}>
            <option value="">Pick one</option>
            {GENDERS.map((g) => (
              <option key={g} value={g}>{cap(g)}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">Category</label>
          <select className={`input ${flag("category")}`} value={top} onChange={(e) => changeCategory(e.target.value, "")}>
            <option value="">Pick one</option>
            {Object.keys(CATEGORY_TREE).map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">Type</label>
          <select className="input" value={sub} onChange={(e) => changeCategory(top, e.target.value)} disabled={!top}>
            <option value="">Pick one</option>
            {(CATEGORY_TREE[top] ?? []).map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="color">Color</label>
          <input id="color" name="color" className="input" defaultValue={item.color} />
        </div>
        <div className="col-span-2">
          <label className="label" htmlFor="material">Material</label>
          <input id="material" name="material" className={`input ${flag("material")}`} defaultValue={item.material} />
        </div>
        <div className="col-span-2">
          <label className="label" htmlFor="styleCode">Style code <span className="font-normal">(exactly as on the tag)</span></label>
          <input id="styleCode" name="styleCode" className={`input font-mono ${flag("style_code")}`} defaultValue={item.styleCode} autoCapitalize="characters" spellCheck={false} />
        </div>
        <div>
          <label className="label" htmlFor="retailPrice">Retail price</label>
          <input id="retailPrice" name="retailPrice" className="input" inputMode="decimal" defaultValue={dollars(item.retailPriceCents)} placeholder="$ on tag" />
        </div>
      </div>

      <div>
        <label className="label" htmlFor="tags">Style tags (comma separated)</label>
        <input id="tags" name="tags" className="input" defaultValue={item.tags.join(", ")} />
      </div>

      <details>
        <summary className="cursor-pointer text-sm font-semibold">Per-platform titles &amp; tags</summary>
        <p className="muted mt-1 text-xs">Empty fields fall back to the main title and tags.</p>
        <div className="mt-3 flex flex-col gap-3">
          <div>
            <label className="label" htmlFor="pc_ebayTitle">eBay title <span className="font-normal">({ebayTitle.length}/80)</span></label>
            <input id="pc_ebayTitle" name="pc_ebayTitle" className="input" value={ebayTitle} onChange={(e) => setEbayTitle(e.target.value)} maxLength={80} />
          </div>
          <div>
            <label className="label" htmlFor="pc_grailedTitle">Grailed title <span className="font-normal">(3–6 words, no brand)</span></label>
            <input id="pc_grailedTitle" name="pc_grailedTitle" className="input" defaultValue={copy.grailedTitle ?? ""} maxLength={60} />
          </div>
          <div>
            <label className="label" htmlFor="pc_poshmarkTitle">Poshmark title</label>
            <input id="pc_poshmarkTitle" name="pc_poshmarkTitle" className="input" defaultValue={copy.poshmarkTitle ?? ""} maxLength={80} />
          </div>
          <div>
            <label className="label" htmlFor="pc_depopFirstLine">Depop first line</label>
            <input id="pc_depopFirstLine" name="pc_depopFirstLine" className="input" defaultValue={copy.depopFirstLine ?? ""} maxLength={100} />
          </div>
          <div>
            <label className="label" htmlFor="pc_grailedTags">Grailed tags (comma separated, up to 10)</label>
            <input id="pc_grailedTags" name="pc_grailedTags" className="input" defaultValue={(copy.grailedTags ?? []).join(", ")} />
          </div>
          <div>
            <label className="label" htmlFor="pc_depopHashtags">Depop hashtags (up to 5)</label>
            <input id="pc_depopHashtags" name="pc_depopHashtags" className="input" defaultValue={(copy.depopHashtags ?? []).join(", ")} />
          </div>
          <div>
            <label className="label" htmlFor="pc_ebaySpecifics">eBay item specifics (one &quot;Name: value&quot; per line)</label>
            <textarea
              id="pc_ebaySpecifics"
              name="pc_ebaySpecifics"
              className="input"
              style={{ minHeight: 100 }}
              defaultValue={(copy.ebaySpecifics ?? []).map((s) => `${s.name}: ${s.value}`).join("\n")}
              placeholder={"Department: Men\nProduct Line: …"}
            />
            <p className="muted mt-1 text-xs">Style Code is added from the Style code field.</p>
          </div>
        </div>
      </details>

      <div>
        <div className="label">Measurements</div>
        <div className="flex flex-col gap-2">
          {rows.map(([k, v], i) => (
            <div key={i} className="flex gap-2">
              <input name={`m_name_${i}`} className="input" value={k} onChange={(e) => setRow(i, 0, e.target.value)} placeholder="e.g. Inseam" />
              <input name={`m_value_${i}`} className="input" value={v} onChange={(e) => setRow(i, 1, e.target.value)} placeholder='e.g. 30"' />
              <button type="button" className="btn btn-sm" aria-label="Remove measurement" onClick={() => setRows((r) => r.filter((_, j) => j !== i))}>
                <X size={16} />
              </button>
            </div>
          ))}
          <button type="button" className="btn btn-sm self-start" onClick={() => setRows((r) => [...r, ["", ""]])}>
            <Plus size={16} /> Add measurement
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>
          <label className="label" htmlFor="price">List price</label>
          <input id="price" name="price" className="input" inputMode="decimal" defaultValue={dollars(item.priceCents)} placeholder="$" />
        </div>
        <div>
          <label className="label" htmlFor="floorPrice">Lowest you&apos;ll take</label>
          <input id="floorPrice" name="floorPrice" className="input" inputMode="decimal" defaultValue={dollars(item.floorPriceCents)} placeholder="$" />
        </div>
        <div>
          <label className="label" htmlFor="cost">Cost (COGS)</label>
          <input id="cost" name="cost" className="input" inputMode="decimal" defaultValue={dollars(item.costCents)} placeholder="$" />
        </div>
        <div>
          <label className="label" htmlFor="weightOz">Weight (oz)</label>
          <input id="weightOz" name="weightOz" className="input" inputMode="numeric" defaultValue={item.weightOz ?? ""} />
        </div>
      </div>

      <details>
        <summary className="cursor-pointer text-sm font-semibold">Sourcing, bin &amp; schedule</summary>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="sourceStore">Sourced from</label>
            <input id="sourceStore" name="sourceStore" className="input" defaultValue={item.sourceStore} />
          </div>
          <div>
            <label className="label" htmlFor="sourcingDate">Sourced on</label>
            <input id="sourcingDate" name="sourcingDate" type="date" className="input" defaultValue={item.sourcingDate ?? ""} />
          </div>
          <div>
            <label className="label" htmlFor="binLocation">Bin / location</label>
            <input id="binLocation" name="binLocation" className="input" defaultValue={item.binLocation} placeholder="A3" />
          </div>
          <div>
            <label className="label" htmlFor="scheduledListAt">Scheduled drop</label>
            <input
              id="scheduledListAt"
              name="scheduledListAt"
              type="datetime-local"
              className="input"
              defaultValue={item.scheduledListAt ? new Date(item.scheduledListAt.getTime() - item.scheduledListAt.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ""}
            />
          </div>
          <div className="col-span-2">
            <div className="label">Publish the scheduled drop to</div>
            <div className="flex flex-wrap gap-2">
              {MARKETPLACE_IDS.filter((m) => MARKETPLACES[m].listsItems).map((m) => (
                <label key={m} className="flex items-center gap-1.5 rounded-lg border border-app px-2 py-1 text-sm">
                  <input type="checkbox" name="scheduledMarketplaces" value={m} defaultChecked={item.scheduledMarketplaces.includes(m)} />
                  {MARKETPLACES[m].name}
                </label>
              ))}
            </div>
          </div>
          <div className="col-span-2">
            <label className="label" htmlFor="notes">Private notes</label>
            <input id="notes" name="notes" className="input" defaultValue={item.notes} />
          </div>
        </div>
      </details>

      <div className="sticky bottom-[calc(80px+env(safe-area-inset-bottom))] flex gap-2 md:static">
        <button className="btn btn-primary flex-1" disabled={pending}>
          <Save size={18} /> {pending ? "Saving…" : saved ? "Saved" : "Save"}
        </button>
        <button
          type="button"
          className="btn btn-danger"
          aria-label="Delete item"
          onClick={() => confirm("Delete this item and its photos? This can't be undone.") && start(() => deleteItem(item.id))}
        >
          <Trash2 size={18} />
        </button>
      </div>
    </form>
  );
}

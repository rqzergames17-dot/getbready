"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, ImagePlus, Sparkles, Star, X, Layers } from "lucide-react";
import { postJson, resizeImage } from "@/lib/client/resize";

type Pic = { id: string; file: File; url: string };
const MAX = 12;

export function SnapAndList({ aiReady }: { aiReady: boolean }) {
  const router = useRouter();
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const [pics, setPics] = useState<Pic[]>([]);
  const [notes, setNotes] = useState("");
  const [cost, setCost] = useState("");
  const [store, setStore] = useState("");
  const [bulk, setBulk] = useState(false);
  const [perItem, setPerItem] = useState(3);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function add(files: FileList | null) {
    if (!files) return;
    const limit = bulk ? 200 : MAX;
    const next = [...files].slice(0, Math.max(0, limit - pics.length)).map((f) => ({ id: crypto.randomUUID(), file: f, url: URL.createObjectURL(f) }));
    setPics((p) => [...p, ...next]);
  }

  async function createItem(group: Pic[], label: string) {
    const fd = new FormData();
    for (const [i, p] of group.entries()) {
      setBusy(`${label}: resizing photo ${i + 1}/${group.length}…`);
      fd.append("photos", await resizeImage(p.file), `photo-${i}.jpg`);
    }
    fd.append("notes", notes);
    fd.append("cost", cost);
    fd.append("sourceStore", store);
    setBusy(`${label}: uploading…`);
    const res = await fetch("/api/items", { method: "POST", body: fd });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || "Upload failed");
    return json.id as string;
  }

  async function go(generate: boolean) {
    setError(null);
    try {
      if (!bulk) {
        const id = await createItem(pics, "Item");
        if (generate && aiReady) {
          setBusy("Reading tags and writing your listing…");
          await postJson(`/api/items/${id}/generate`, {});
        }
        router.push(`/items/${id}?new=1`);
        return;
      }
      const groups: Pic[][] = [];
      for (let i = 0; i < pics.length; i += perItem) groups.push(pics.slice(i, i + perItem));
      const ids: string[] = [];
      for (const [i, g] of groups.entries()) ids.push(await createItem(g, `Item ${i + 1}/${groups.length}`));
      if (generate && aiReady) {
        setBusy(`Generating ${ids.length} listings (3 at a time)…`);
        await postJson("/api/items/bulk-generate", { ids });
      }
      router.push("/inventory?status=draft");
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  const groupsCount = Math.ceil(pics.length / perItem);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight">{bulk ? "Bulk add" : "Snap & list"}</h1>
        <button className="btn btn-sm" onClick={() => setBulk((b) => !b)} disabled={!!busy}>
          <Layers size={16} /> {bulk ? "Single item" : "Bulk"}
        </button>
      </div>
      {!aiReady && (
        <p className="rounded-xl bg-[var(--surface-2)] p-3 text-sm">
          <b>Free mode.</b> After you save, the next screen walks you through writing the listing in your Claude app and pasting it back.
        </p>
      )}

      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      <input ref={libraryRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />

      <div className="grid grid-cols-2 gap-3">
        <button className="card flex h-28 flex-col items-center justify-center gap-2 font-semibold" onClick={() => cameraRef.current?.click()} disabled={!!busy}>
          <Camera size={30} className="text-crust-600" /> Take photo
        </button>
        <button className="card flex h-28 flex-col items-center justify-center gap-2 font-semibold" onClick={() => libraryRef.current?.click()} disabled={!!busy}>
          <ImagePlus size={30} className="text-crust-600" /> From library
        </button>
      </div>

      {pics.length > 0 && (
        <div>
          <div className="muted mb-2 text-xs">
            {bulk
              ? `${pics.length} photos → ${groupsCount} item${groupsCount === 1 ? "" : "s"} (in the order you picked them)`
              : `${pics.length}/${MAX} photos · first photo is the cover · tap ★ to make cover`}
          </div>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
            {pics.map((p, i) => (
              <div
                key={p.id}
                className={`relative aspect-square overflow-hidden rounded-xl ${bulk && Math.floor(i / perItem) % 2 ? "ring-2 ring-sky-400" : bulk ? "ring-2 ring-crust-400" : ""}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt="" className="h-full w-full object-cover" />
                <button
                  className="absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-full bg-black/60 text-white"
                  onClick={() => setPics((ps) => ps.filter((x) => x.id !== p.id))}
                  aria-label="Remove photo"
                >
                  <X size={14} />
                </button>
                {!bulk && i > 0 && (
                  <button
                    className="absolute bottom-1 left-1 grid h-7 w-7 place-items-center rounded-full bg-black/60 text-white"
                    onClick={() => setPics((ps) => [p, ...ps.filter((x) => x.id !== p.id)])}
                    aria-label="Make cover photo"
                  >
                    <Star size={14} />
                  </button>
                )}
                {!bulk && i === 0 && <span className="absolute bottom-1 left-1 rounded bg-crust-500 px-1.5 text-[10px] font-bold text-white">COVER</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      {bulk && (
        <div>
          <label className="label">Photos per item</label>
          <select className="input" value={perItem} onChange={(e) => setPerItem(Number(e.target.value))}>
            {[1, 2, 3, 4, 5, 6, 8].map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </div>
      )}

      <details className="card p-4">
        <summary className="cursor-pointer font-semibold">Cost &amp; notes (optional)</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">What you paid{bulk ? " (each)" : ""}</label>
            <input className="input" inputMode="decimal" placeholder="$0.00" value={cost} onChange={(e) => setCost(e.target.value)} />
          </div>
          <div>
            <label className="label">Where you got it</label>
            <input className="input" placeholder="Goodwill on 5th" value={store} onChange={(e) => setStore(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <label className="label">Notes for the AI</label>
            <input className="input" placeholder="e.g. small stain on left cuff, women's" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
      </details>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="sticky bottom-[calc(80px+env(safe-area-inset-bottom))] flex flex-col gap-2 md:static">
        {aiReady ? (
          <>
            <button className="btn btn-primary h-14 text-base" disabled={!pics.length || !!busy} onClick={() => go(true)}>
              <Sparkles size={20} /> {busy ?? (bulk ? `Bulk generate ${groupsCount} listings` : "Generate listing")}
            </button>
            <button className="btn" disabled={!pics.length || !!busy} onClick={() => go(false)}>
              Save as draft without AI
            </button>
          </>
        ) : (
          <button className="btn btn-primary h-14 text-base" disabled={!pics.length || !!busy} onClick={() => go(false)}>
            <Sparkles size={20} /> {busy ?? (bulk ? `Save ${groupsCount} drafts` : "Save & write the listing")}
          </button>
        )}
      </div>
    </div>
  );
}

"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, ImagePlus, Trash2, Wand2, Sparkles } from "lucide-react";
import { postJson, resizeImage } from "@/lib/client/resize";

type P = { id: string; url: string; cleaned: boolean };

export function PhotoManager({ itemId, photos, aiReady }: { itemId: string; photos: P[]; aiReady: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  async function run(label: string, fn: () => Promise<unknown>) {
    setBusy(label);
    setError(null);
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    await run("Uploading…", async () => {
      const fd = new FormData();
      for (const f of files) fd.append("photos", await resizeImage(f), "photo.jpg");
      const res = await fetch(`/api/items/${itemId}/photos`, { method: "POST", body: fd });
      if (!res.ok) throw new Error((await res.json()).error);
    });
  }

  async function move(id: string, dir: -1 | 1) {
    const order = photos.map((p) => p.id);
    const i = order.indexOf(id);
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    await run("Saving order…", async () => {
      await fetch(`/api/items/${itemId}/photos`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ order }) });
    });
  }

  const sel = photos.find((p) => p.id === selected);

  return (
    <div className="card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="font-bold">Photos ({photos.length}/16)</h3>
        <div className="flex gap-2">
          {aiReady && (
            <button
              className="btn btn-sm"
              disabled={!!busy || !photos.length}
              onClick={() =>
                confirm("Rewrite every field from the photos? Your edits will be replaced.") &&
                run("AI is rewriting the listing…", () => postJson(`/api/items/${itemId}/generate`, { overwrite: true }))
              }
            >
              <Sparkles size={16} /> Regenerate
            </button>
          )}
          <button className="btn btn-sm" disabled={!!busy || photos.length >= 16} onClick={() => input.current?.click()}>
            <ImagePlus size={16} /> Add
          </button>
        </div>
      </div>
      <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
      {photos.length === 0 ? (
        <button className="muted flex h-32 w-full items-center justify-center rounded-xl border-2 border-dashed border-app text-sm" onClick={() => input.current?.click()}>
          Add photos
        </button>
      ) : (
        <div className="flex snap-x gap-2 overflow-x-auto pb-1">
          {photos.map((p, i) => (
            <button
              key={p.id}
              onClick={() => setSelected(selected === p.id ? null : p.id)}
              className={`relative h-28 w-28 shrink-0 snap-start overflow-hidden rounded-xl ${selected === p.id ? "ring-3 ring-crust-500" : ""}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />
              {i === 0 && <span className="absolute bottom-1 left-1 rounded bg-crust-500 px-1.5 text-[10px] font-bold text-white">COVER</span>}
              {p.cleaned && <span className="absolute right-1 top-1 rounded bg-sky-600 px-1.5 text-[10px] font-bold text-white">CLEAN</span>}
            </button>
          ))}
        </div>
      )}
      {sel && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn btn-sm" onClick={() => move(sel.id, -1)} disabled={!!busy}><ChevronLeft size={16} /> Earlier</button>
          <button className="btn btn-sm" onClick={() => move(sel.id, 1)} disabled={!!busy}>Later <ChevronRight size={16} /></button>
          <button
            className="btn btn-sm"
            disabled={!!busy}
            onClick={() => run(sel.cleaned ? "Restoring original…" : "Removing background…", () => postJson(`/api/items/${itemId}/photos/${sel.id}`, { revert: sel.cleaned }))}
          >
            <Wand2 size={16} /> {sel.cleaned ? "Use original" : "Clean background"}
          </button>
          <button
            className="btn btn-sm btn-danger"
            disabled={!!busy}
            onClick={() =>
              run("Deleting…", async () => {
                await fetch(`/api/items/${itemId}/photos/${sel.id}`, { method: "DELETE" });
                setSelected(null);
              })
            }
          >
            <Trash2 size={16} /> Delete
          </button>
        </div>
      )}
      {busy && <p className="muted mt-2 text-sm">{busy}</p>}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer font-semibold">Designer shot list</summary>
        <ul className="muted mt-2 list-disc pl-5 text-xs leading-relaxed">
          <li>Front and back, flat or on a hanger</li>
          <li>Brand / neck label and size tag</li>
          <li>Care tag (Grailed asks for brand and care tag photos)</li>
          <li>Hang tag showing the style code</li>
          <li>Logo, print or paint close-ups</li>
          <li>Any sample marks, cut labels or flaws</li>
          <li>Measurement shots with the tape visible</li>
        </ul>
        <p className="muted mt-2 text-xs">Keep receipts and sample-sale emails private. Don&apos;t upload them here.</p>
      </details>
    </div>
  );
}

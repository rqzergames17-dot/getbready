"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ClipboardPaste, Copy, Download, ExternalLink, Sparkles } from "lucide-react";
import { postJson } from "@/lib/client/resize";
import { savePhotos } from "@/lib/client/photos";

// Free mode: the seller runs the listing through their own Claude app (no API cost),
// then pastes the reply back here and every field fills in.
export function ClaudeAppHelper({ itemId, photos, open }: { itemId: string; photos: string[]; open: boolean }) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [photoMsg, setPhotoMsg] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // Own the open state so the card doesn't snap shut when the page refreshes after filling.
  const [isOpen, setIsOpen] = useState(open);

  async function copyPrompt() {
    setError(null);
    try {
      // iOS only allows clipboard writes right after a tap, so hand ClipboardItem
      // a promise for the text instead of awaiting the fetch first.
      const promptBlob = fetch(`/api/items/${itemId}/manual`).then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error);
        return new Blob([j.prompt], { type: "text/plain" });
      });
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": promptBlob })]);
      } else {
        await navigator.clipboard.writeText(await (await promptBlob).text());
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (e) {
      setError(`Couldn't copy: ${(e as Error).message}`);
    }
  }

  async function apply() {
    setBusy(true);
    setError(null);
    try {
      const r = await postJson<{ styleCode?: string; pricing: { low: number; high: number; why: string } }>(`/api/items/${itemId}/manual`, { text });
      const parts = [
        "Filled!",
        r.pricing.low ? `Claude's price range: $${r.pricing.low}–$${r.pricing.high}. ${r.pricing.why}` : "",
        r.styleCode ? `Style code ${r.styleCode}: check it against the tag letter by letter.` : "",
        "Set “Lowest you'll take” yourself from your cost and sold comps.",
      ];
      setDone(parts.filter(Boolean).join(" "));
      setText("");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="card p-4" open={isOpen} onToggle={(e) => setIsOpen(e.currentTarget.open)}>
      <summary className="flex cursor-pointer items-center gap-2 font-bold">
        <Sparkles size={18} className="text-crust-600" /> Write it with the Claude app <span className="muted text-xs font-normal">free</span>
      </summary>
      <ol className="mt-3 flex flex-col gap-4 text-sm">
        <li>
          <div className="mb-1.5 font-semibold">1. Copy the prompt and save the photos</div>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn" onClick={copyPrompt}>
              {copied ? <Check size={16} className="text-emerald-600" /> : <Copy size={16} />} {copied ? "Copied" : "Copy prompt"}
            </button>
            <button
              className="btn"
              disabled={!photos.length}
              onClick={async () => {
                setPhotoMsg("Preparing…");
                setPhotoMsg((await savePhotos(photos)) || null);
              }}
            >
              <Download size={16} /> Save photos
            </button>
          </div>
          {photoMsg && <p className="muted mt-1 text-xs">{photoMsg}</p>}
        </li>
        <li>
          <div className="mb-1.5 font-semibold">2. In Claude: new chat, attach the photos, paste, send</div>
          <a className="btn w-full" href="https://claude.ai/new" target="_blank" rel="noreferrer">
            <ExternalLink size={16} /> Open Claude
          </a>
          <p className="muted mt-1 text-xs">Or use the Claude app on your phone. Then copy Claude&apos;s whole reply.</p>
        </li>
        <li>
          <div className="mb-1.5 font-semibold">3. Paste Claude&apos;s reply here</div>
          <textarea
            className="input font-mono text-xs"
            style={{ minHeight: 110 }}
            placeholder='{ "title": "…", … }'
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button className="btn btn-primary mt-2 w-full" disabled={busy || !text.trim()} onClick={apply}>
            <ClipboardPaste size={16} /> {busy ? "Filling…" : "Fill my listing"}
          </button>
        </li>
      </ol>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      {done && <p className="mt-2 rounded-xl bg-emerald-50 p-2 text-sm text-emerald-900 dark:bg-emerald-900/30 dark:text-emerald-200">{done}</p>}
    </details>
  );
}

"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Download, ExternalLink } from "lucide-react";
import { confirmDelistedAction, confirmListedAction } from "../../../actions";

type Field = { label: string; value: string; long?: boolean };

export function AssistHelper(props: {
  itemId: string;
  market: string;
  marketName: string;
  newListingUrl: string;
  listingUrl: string | null;
  removing: boolean;
  fields: Field[];
  photos: string[];
}) {
  const router = useRouter();
  const [copied, setCopied] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [pending, start] = useTransition();
  const [photoMsg, setPhotoMsg] = useState<string | null>(null);

  async function copy(label: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopied(label);
    setTimeout(() => setCopied((c) => (c === label ? null : c)), 1500);
  }

  async function savePhotos() {
    setPhotoMsg("Preparing photos…");
    const files = await Promise.all(
      props.photos.map(async (src, i) => {
        const blob = await (await fetch(src)).blob();
        return new File([blob], `photo-${i + 1}.jpg`, { type: "image/jpeg" });
      }),
    );
    // Phones: the share sheet has "Save Images" (iOS) / "Save to device" (Android).
    if (navigator.canShare?.({ files })) {
      try {
        await navigator.share({ files });
        setPhotoMsg(null);
        return;
      } catch {
        /* user cancelled: fall through to downloads */
      }
    }
    for (const f of files) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(f);
      a.download = f.name;
      a.click();
    }
    setPhotoMsg(`${files.length} photos downloaded`);
  }

  if (props.removing) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-bold">Remove from {props.marketName}</h1>
        <p className="muted">This sold somewhere else. Delete or mark it sold on {props.marketName} so nobody else buys it.</p>
        {props.listingUrl ? (
          <a className="btn btn-primary h-14" href={props.listingUrl} target="_blank" rel="noreferrer">
            <ExternalLink size={18} /> Open the {props.marketName} listing
          </a>
        ) : (
          <p className="text-sm">No link saved. Find it in your {props.marketName} closet.</p>
        )}
        <button
          className="btn h-12"
          disabled={pending}
          onClick={() => start(async () => { await confirmDelistedAction(props.itemId, props.market); router.push(`/items/${props.itemId}`); })}
        >
          <Check size={18} /> Done, it&apos;s removed
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-bold">Post to {props.marketName}</h1>
        <p className="muted text-sm">1. Save the photos. 2. Open {props.marketName}. 3. Tap each field to copy it, then paste.</p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button className="btn h-14" onClick={savePhotos}>
          <Download size={18} /> Save {props.photos.length} photos
        </button>
        <a className="btn btn-primary h-14" href={props.newListingUrl} target="_blank" rel="noreferrer">
          <ExternalLink size={18} /> Open {props.marketName}
        </a>
      </div>
      {photoMsg && <p className="muted text-sm">{photoMsg}</p>}

      <div className="flex flex-col gap-2">
        {props.fields.map((f) => (
          <button key={f.label} onClick={() => copy(f.label, f.value)} className="card flex items-start gap-3 p-3 text-left active:scale-[0.99]">
            <div className="min-w-0 flex-1">
              <div className="muted text-xs font-semibold">{f.label}</div>
              <div className={`text-sm ${f.long ? "line-clamp-4 whitespace-pre-line" : "truncate"}`}>{f.value}</div>
            </div>
            <span className={`shrink-0 ${copied === f.label ? "text-emerald-600" : "text-crust-600"}`}>
              {copied === f.label ? <Check size={20} /> : <Copy size={20} />}
            </span>
          </button>
        ))}
      </div>

      <div className="card flex flex-col gap-2 p-4">
        <label className="label" htmlFor="url">Posted? Paste the listing link (optional)</label>
        <input id="url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={`https://…`} />
        <button
          className="btn btn-primary"
          disabled={pending}
          onClick={() => start(async () => { await confirmListedAction(props.itemId, props.market, url); router.push(`/items/${props.itemId}`); })}
        >
          <Check size={18} /> I posted it
        </button>
      </div>
    </div>
  );
}

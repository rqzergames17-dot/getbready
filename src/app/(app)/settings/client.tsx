"use client";
import { useEffect, useState, useTransition } from "react";
import { Bell, BellOff, Copy, KeyRound, Trash2 } from "lucide-react";
import { createExtensionTokenAction, revokeTokenAction } from "../actions";

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

export function PushToggle({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<"unsupported" | "off" | "on" | "denied" | "loading">("loading");
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return setState("unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      setState(sub ? "on" : "off");
    })();
  }, []);

  async function enable() {
    setMsg(null);
    try {
      const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
      await navigator.serviceWorker.ready;
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState("denied");
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
      const res = await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub) });
      if (!res.ok) throw new Error("Could not save subscription");
      setState("on");
      setMsg("Done. Sale alerts will show up on this device.");
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  async function disable() {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await fetch("/api/push/subscribe", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
      await sub.unsubscribe();
    }
    setState("off");
  }

  if (!publicKey) return <p className="muted text-sm">Push isn&apos;t configured on the server yet (VAPID keys missing).</p>;
  if (state === "unsupported")
    return (
      <p className="muted text-sm">
        This browser can&apos;t do push. On iPhone: open in Safari, tap Share → <b>Add to Home Screen</b>, open the app from your home screen, then come back here.
      </p>
    );
  if (state === "denied") return <p className="muted text-sm">Notifications are blocked for this site. Allow them in your browser/phone settings.</p>;
  return (
    <div className="flex flex-col gap-2">
      {state === "on" ? (
        <button className="btn self-start" onClick={disable}>
          <BellOff size={18} /> Turn off alerts on this device
        </button>
      ) : (
        <button className="btn btn-primary self-start" onClick={enable} disabled={state === "loading"}>
          <Bell size={18} /> Turn on sale alerts on this device
        </button>
      )}
      {msg && <p className="text-sm">{msg}</p>}
    </div>
  );
}

export function ExtensionPairing({ appUrl, tokens }: { appUrl: string; tokens: Array<{ id: string; createdAt: string; lastUsedAt: string | null }> }) {
  const [token, setToken] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const origin = typeof window !== "undefined" ? window.location.origin : appUrl;
  return (
    <div className="flex flex-col gap-3">
      <button className="btn btn-primary self-start" disabled={pending} onClick={() => start(async () => setToken(await createExtensionTokenAction()))}>
        <KeyRound size={18} /> Create pairing token
      </button>
      {token && (
        <div className="rounded-xl bg-[var(--surface-2)] p-3 text-sm">
          <p className="mb-2 font-semibold">Paste these into the extension popup. The token is shown once.</p>
          <div className="mb-1">App URL: <code className="break-all">{origin}</code></div>
          <div className="flex items-center gap-2">
            <code className="break-all">{token}</code>
            <button className="btn btn-sm" onClick={() => navigator.clipboard.writeText(token)} aria-label="Copy token">
              <Copy size={14} />
            </button>
          </div>
        </div>
      )}
      {tokens.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm">
          {tokens.map((t) => (
            <li key={t.id} className="flex items-center gap-2">
              <span className="muted">
                Token created {new Date(t.createdAt).toLocaleDateString()} · {t.lastUsedAt ? `last used ${new Date(t.lastUsedAt).toLocaleString()}` : "never used"}
              </span>
              <button className="btn btn-sm btn-danger ml-auto" onClick={() => start(() => revokeTokenAction(t.id))} aria-label="Revoke token">
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

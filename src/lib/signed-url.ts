import { createHmac, timingSafeEqual } from "node:crypto";

// Public, expiring links to photos so eBay/Shopify servers (and the browser
// extension) can download them without a login cookie.

function sign(key: string, exp: number) {
  return createHmac("sha256", process.env.SESSION_SECRET ?? "").update(`${key}:${exp}`).digest("base64url");
}

export function signedFileUrl(key: string, ttlSeconds = 60 * 60 * 24 * 7, absolute = true): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const path = `/api/files/${key}?exp=${exp}&sig=${sign(key, exp)}`;
  return absolute ? `${(process.env.APP_URL ?? "").replace(/\/$/, "")}${path}` : path;
}

export function verifySignature(key: string, exp: string | null, sig: string | null): boolean {
  if (!exp || !sig) return false;
  const e = Number(exp);
  if (!Number.isFinite(e) || e < Date.now() / 1000) return false;
  const a = Buffer.from(sign(key, e));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

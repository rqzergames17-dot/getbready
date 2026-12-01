import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";

// Local-disk storage. Swap these functions for S3/R2 when deploying somewhere
// without a persistent disk (the rest of the app only uses these four calls).

function root() {
  return path.resolve(process.env.UPLOAD_DIR || "./uploads");
}

function safeJoin(key: string) {
  const p = path.resolve(root(), key);
  if (!p.startsWith(root() + path.sep)) throw new Error("Invalid storage key");
  return p;
}

export type StoredImage = { key: string; width: number; height: number };

/** Normalize a phone photo: fix rotation, strip EXIF/GPS, cap at 1600px, save as JPEG. */
export async function saveImage(userId: string, input: Buffer): Promise<StoredImage> {
  const { data, info } = await sharp(input)
    .rotate()
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  const key = `${userId}/${randomUUID()}.jpg`;
  const file = safeJoin(key);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, data);
  return { key, width: info.width, height: info.height };
}

export async function saveRaw(userId: string, data: Buffer, ext: string): Promise<string> {
  const key = `${userId}/${randomUUID()}.${ext}`;
  const file = safeJoin(key);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, data);
  return key;
}

export async function readFile(key: string): Promise<Buffer> {
  return fs.readFile(safeJoin(key));
}

export async function deleteFile(key: string): Promise<void> {
  await fs.rm(safeJoin(key), { force: true });
}

/** URL the browser uses to show a stored file (served by /api/files/[...key]). */
export function fileUrl(key: string): string {
  return `/api/files/${key}`;
}

/** Smaller JPEG for sending to the AI (keeps token cost down). */
export async function aiThumbnail(key: string): Promise<Buffer> {
  return sharp(await readFile(key)).resize({ width: 1024, height: 1024, fit: "inside" }).jpeg({ quality: 80 }).toBuffer();
}

/** Optional background removal via remove.bg. Returns the new key, or null if not configured/failed. */
export async function removeBackground(userId: string, key: string): Promise<string | null> {
  const apiKey = process.env.REMOVE_BG_API_KEY;
  if (!apiKey) return null;
  const form = new FormData();
  form.append("image_file", new Blob([new Uint8Array(await readFile(key))]), "photo.jpg");
  form.append("size", "auto");
  form.append("bg_color", "ffffff");
  const res = await fetch("https://api.remove.bg/v1.0/removebg", {
    method: "POST",
    headers: { "X-Api-Key": apiKey },
    body: form,
  });
  if (!res.ok) {
    console.error("remove.bg failed", res.status, await res.text().catch(() => ""));
    return null;
  }
  const out = await sharp(Buffer.from(await res.arrayBuffer())).jpeg({ quality: 88 }).toBuffer();
  return saveRaw(userId, out, "jpg");
}

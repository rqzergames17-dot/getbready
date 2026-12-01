import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { withUser } from "@/lib/api";
import { deleteFile, removeBackground } from "@/lib/storage";
import { ownedItems } from "@/lib/services/items";

type Ctx = { params: Promise<{ id: string; photoId: string }> };

async function load(userId: string, id: string, photoId: string) {
  const [item] = await ownedItems(userId, [id]);
  if (!item) return null;
  const [photo] = await db
    .select()
    .from(schema.itemPhotos)
    .where(and(eq(schema.itemPhotos.id, photoId), eq(schema.itemPhotos.itemId, id)));
  return photo ?? null;
}

export const DELETE = withUser<Ctx>(async (_req, user, { params }) => {
  const { id, photoId } = await params;
  const photo = await load(user.id, id, photoId);
  if (!photo) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await db.delete(schema.itemPhotos).where(eq(schema.itemPhotos.id, photo.id));
  await deleteFile(photo.path);
  if (photo.cleanedPath) await deleteFile(photo.cleanedPath);
  return NextResponse.json({ ok: true });
});

// POST = clean up background (remove.bg). Toggle back by POSTing { revert: true }.
export const POST = withUser<Ctx>(async (req, user, { params }) => {
  const { id, photoId } = await params;
  const photo = await load(user.id, id, photoId);
  if (!photo) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as { revert?: boolean };
  if (body.revert) {
    if (photo.cleanedPath) await deleteFile(photo.cleanedPath);
    await db.update(schema.itemPhotos).set({ cleanedPath: null }).where(eq(schema.itemPhotos.id, photo.id));
    return NextResponse.json({ ok: true });
  }
  if (!process.env.REMOVE_BG_API_KEY) {
    return NextResponse.json({ error: "Background removal isn't set up. Add REMOVE_BG_API_KEY (remove.bg) to enable it." }, { status: 400 });
  }
  const cleaned = await removeBackground(user.id, photo.path);
  if (!cleaned) return NextResponse.json({ error: "Background removal failed" }, { status: 502 });
  await db.update(schema.itemPhotos).set({ cleanedPath: cleaned }).where(eq(schema.itemPhotos.id, photo.id));
  return NextResponse.json({ ok: true, cleanedPath: cleaned });
});

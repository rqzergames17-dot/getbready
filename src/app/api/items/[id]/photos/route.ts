import { NextResponse } from "next/server";
import { and, eq, max } from "drizzle-orm";
import { db, schema } from "@/db";
import { withUser } from "@/lib/api";
import { saveImage } from "@/lib/storage";
import { ownedItems } from "@/lib/services/items";

const MAX_PHOTOS = 12;

// Upload one or more photos to an item (multipart field "photos").
export const POST = withUser<{ params: Promise<{ id: string }> }>(async (req, user, { params }) => {
  const { id } = await params;
  const [item] = await ownedItems(user.id, [id]);
  if (!item) return NextResponse.json({ error: "Item not found" }, { status: 404 });
  const form = await req.formData();
  const files = form.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  const existing = await db.select().from(schema.itemPhotos).where(eq(schema.itemPhotos.itemId, id));
  if (existing.length + files.length > MAX_PHOTOS) {
    return NextResponse.json({ error: `Max ${MAX_PHOTOS} photos per item` }, { status: 400 });
  }
  const [{ pos }] = await db.select({ pos: max(schema.itemPhotos.position) }).from(schema.itemPhotos).where(eq(schema.itemPhotos.itemId, id));
  let next = (pos ?? -1) + 1;
  const saved = [];
  for (const f of files) {
    const img = await saveImage(user.id, Buffer.from(await f.arrayBuffer()));
    const [row] = await db
      .insert(schema.itemPhotos)
      .values({ itemId: id, path: img.key, width: img.width, height: img.height, position: next++ })
      .returning();
    saved.push(row);
  }
  return NextResponse.json({ photos: saved });
});

// Reorder: body { order: photoId[] }
export const PATCH = withUser<{ params: Promise<{ id: string }> }>(async (req, user, { params }) => {
  const { id } = await params;
  const [item] = await ownedItems(user.id, [id]);
  if (!item) return NextResponse.json({ error: "Item not found" }, { status: 404 });
  const { order } = (await req.json()) as { order: string[] };
  await Promise.all(
    order.map((photoId, i) =>
      db.update(schema.itemPhotos).set({ position: i }).where(and(eq(schema.itemPhotos.id, photoId), eq(schema.itemPhotos.itemId, id))),
    ),
  );
  return NextResponse.json({ ok: true });
});

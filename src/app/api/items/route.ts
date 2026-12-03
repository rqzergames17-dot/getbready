import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { withUser } from "@/lib/api";
import { saveImage } from "@/lib/storage";
import { nextSku } from "@/lib/services/items";

// Create a draft item, optionally with photos (multipart "photos"). Used by Snap & List.
export const POST = withUser(async (req, user) => {
  const form = await req.formData().catch(() => null);
  const files = (form?.getAll("photos") ?? []).filter((f): f is File => f instanceof File && f.size > 0).slice(0, 16);
  const [item] = await db
    .insert(schema.inventoryItems)
    .values({
      userId: user.id,
      sku: await nextSku(user.id),
      notes: String(form?.get("notes") ?? ""),
      costCents: Math.round(Number(form?.get("cost") || 0) * 100),
      sourceStore: String(form?.get("sourceStore") ?? ""),
      sourcingDate: new Date().toISOString().slice(0, 10),
    })
    .returning();
  let pos = 0;
  for (const f of files) {
    const img = await saveImage(user.id, Buffer.from(await f.arrayBuffer()));
    await db.insert(schema.itemPhotos).values({ itemId: item.id, path: img.key, width: img.width, height: img.height, position: pos++ });
  }
  return NextResponse.json({ id: item.id, sku: item.sku });
});

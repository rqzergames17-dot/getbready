import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { withUser } from "@/lib/api";
import { isMarketplaceId } from "@/lib/marketplaces";
import { confirmListed } from "@/lib/services/crosslist";
import { recomputeItemStatus } from "@/lib/services/items";
import { logActivity } from "@/lib/services/notify";

// Body: { status: "opened" | "done" | "failed", url?: string, error?: string }
export const PATCH = withUser<{ params: Promise<{ id: string }> }>(async (req, user, { params }) => {
  const { id } = await params;
  const body = (await req.json()) as { status: string; url?: string; error?: string };
  const [task] = await db
    .select()
    .from(schema.extensionTasks)
    .where(and(eq(schema.extensionTasks.id, id), eq(schema.extensionTasks.userId, user.id)));
  if (!task || !isMarketplaceId(task.marketplace)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!["opened", "done", "failed"].includes(body.status)) return NextResponse.json({ error: "Bad status" }, { status: 400 });

  await db
    .update(schema.extensionTasks)
    .set({ status: body.status, error: body.error ?? null, externalUrl: body.url ?? task.externalUrl, updatedAt: new Date() })
    .where(eq(schema.extensionTasks.id, id));

  if (body.status === "done") {
    const listingWhere = and(eq(schema.platformListings.itemId, task.itemId), eq(schema.platformListings.marketplace, task.marketplace));
    if (task.action === "list") {
      await confirmListed(user.id, task.itemId, task.marketplace, body.url ?? null);
    } else if (task.action === "delist") {
      await db.update(schema.platformListings).set({ status: "delisted", errors: [], delistedAt: new Date() }).where(listingWhere);
      await recomputeItemStatus(task.itemId);
      await logActivity(user.id, `Removed from ${task.marketplace} via extension`, { itemId: task.itemId, marketplace: task.marketplace });
    } else if (task.action === "relist") {
      await db
        .update(schema.platformListings)
        .set({ status: "active", url: body.url ?? undefined, listedAt: new Date(), lastRelistAt: new Date(), likes: 0 })
        .where(listingWhere);
      await logActivity(user.id, `Relisted on ${task.marketplace} via extension`, { itemId: task.itemId, marketplace: task.marketplace });
    }
  }
  if (body.status === "failed") {
    await logActivity(user.id, `Extension couldn't ${task.action} on ${task.marketplace}: ${body.error ?? "unknown error"}`, {
      itemId: task.itemId,
      marketplace: task.marketplace,
      level: "error",
    });
  }
  return NextResponse.json({ ok: true });
});

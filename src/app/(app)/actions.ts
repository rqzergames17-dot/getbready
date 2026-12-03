"use server";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import type { ConnectionSettings, AutomationConfig } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { randomToken, sha256 } from "@/lib/crypto";
import { isMarketplaceId, MARKETPLACES, type ConnectionMode, type MarketplaceId } from "@/lib/marketplaces/registry";
import { cleanPlatformCopy, parseSpecifics, splitList } from "@/lib/marketplaces/platform-copy";
import { parseDollars } from "@/lib/money";
import { crosslist, confirmListed, delistOne, type CrosslistOutcome } from "@/lib/services/crosslist";
import { ownedItems, recomputeItemStatus } from "@/lib/services/items";
import { logActivity } from "@/lib/services/notify";
import { deleteSale, recordSale } from "@/lib/services/sales";
import { getConnection } from "@/lib/services/connections";
import { runRuleNow } from "@/lib/services/automation";
import { deleteFile } from "@/lib/storage";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

// ---------------- Items ----------------

export async function saveItem(itemId: string, form: FormData) {
  const user = await requireUser();
  const [item] = await ownedItems(user.id, [itemId]);
  if (!item) throw new Error("Item not found");
  const measurements: Record<string, string> = {};
  for (const [k, v] of form.entries()) {
    const m = /^m_name_(\d+)$/.exec(k);
    if (m && String(v).trim()) measurements[String(v).trim()] = str(form, `m_value_${m[1]}`);
  }
  const scheduled = str(form, "scheduledListAt");
  await db
    .update(schema.inventoryItems)
    .set({
      title: str(form, "title"),
      description: String(form.get("description") ?? ""),
      brand: str(form, "brand"),
      category: str(form, "category"),
      gender: str(form, "gender"),
      size: str(form, "size"),
      color: str(form, "color"),
      material: str(form, "material"),
      condition: str(form, "condition"),
      tags: str(form, "tags")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      measurements,
      styleCode: str(form, "styleCode"),
      retailPriceCents: parseDollars(str(form, "retailPrice")),
      platformCopy: cleanPlatformCopy({
        productName: item.platformCopy.productName,
        ebayTitle: str(form, "pc_ebayTitle"),
        grailedTitle: str(form, "pc_grailedTitle"),
        poshmarkTitle: str(form, "pc_poshmarkTitle"),
        depopFirstLine: str(form, "pc_depopFirstLine"),
        grailedTags: splitList(str(form, "pc_grailedTags")),
        depopHashtags: splitList(str(form, "pc_depopHashtags"), true),
        ebaySpecifics: parseSpecifics(String(form.get("pc_ebaySpecifics") ?? "")),
      }),
      priceCents: parseDollars(str(form, "price")),
      floorPriceCents: parseDollars(str(form, "floorPrice")),
      costCents: parseDollars(str(form, "cost")) ?? 0,
      sourceStore: str(form, "sourceStore"),
      sourcingDate: str(form, "sourcingDate") || null,
      binLocation: str(form, "binLocation"),
      weightOz: str(form, "weightOz") ? Number(str(form, "weightOz")) : null,
      notes: str(form, "notes"),
      scheduledListAt: scheduled ? new Date(scheduled) : null,
      scheduledMarketplaces: form.getAll("scheduledMarketplaces").map(String).filter(isMarketplaceId),
      updatedAt: new Date(),
    })
    .where(eq(schema.inventoryItems.id, itemId));
  revalidatePath(`/items/${itemId}`);
  revalidatePath("/inventory");
}

export async function deleteItem(itemId: string) {
  const user = await requireUser();
  const [item] = await ownedItems(user.id, [itemId]);
  if (!item) return;
  const photos = await db.select().from(schema.itemPhotos).where(eq(schema.itemPhotos.itemId, itemId));
  await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, itemId));
  await Promise.all(photos.flatMap((p) => [deleteFile(p.path), p.cleanedPath ? deleteFile(p.cleanedPath) : null]));
  revalidatePath("/inventory");
  redirect("/inventory");
}

export async function crosslistAction(itemIds: string[], marketplaces: string[]): Promise<CrosslistOutcome[]> {
  const user = await requireUser();
  const owned = (await ownedItems(user.id, itemIds)).map((i) => i.id);
  const out = await crosslist(user.id, owned, marketplaces);
  revalidatePath("/inventory");
  owned.forEach((id) => revalidatePath(`/items/${id}`));
  return out;
}

export async function delistAction(itemId: string, marketplace: string) {
  const user = await requireUser();
  if (!isMarketplaceId(marketplace)) return { ok: false, message: "Unknown marketplace" };
  const r = await delistOne(user.id, itemId, marketplace);
  revalidatePath(`/items/${itemId}`);
  return r;
}

export async function confirmListedAction(itemId: string, marketplace: string, url: string) {
  const user = await requireUser();
  if (!isMarketplaceId(marketplace)) return;
  const [item] = await ownedItems(user.id, [itemId]);
  if (!item) return;
  await confirmListed(user.id, itemId, marketplace, url.trim() || null);
  // Any matching extension task is done too.
  await db
    .update(schema.extensionTasks)
    .set({ status: "done", externalUrl: url || null, updatedAt: new Date() })
    .where(
      and(
        eq(schema.extensionTasks.itemId, itemId),
        eq(schema.extensionTasks.marketplace, marketplace),
        eq(schema.extensionTasks.action, "list"),
        inArray(schema.extensionTasks.status, ["queued", "opened"]),
      ),
    );
  revalidatePath(`/items/${itemId}`);
}

/** For listings flagged "needs action" after a manual delist on a no-API marketplace. */
export async function confirmDelistedAction(itemId: string, marketplace: string) {
  const user = await requireUser();
  await db
    .update(schema.platformListings)
    .set({ status: "delisted", errors: [], delistedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(schema.platformListings.userId, user.id),
        eq(schema.platformListings.itemId, itemId),
        eq(schema.platformListings.marketplace, marketplace),
      ),
    );
  await db
    .update(schema.extensionTasks)
    .set({ status: "done", updatedAt: new Date() })
    .where(
      and(
        eq(schema.extensionTasks.itemId, itemId),
        eq(schema.extensionTasks.marketplace, marketplace),
        eq(schema.extensionTasks.action, "delist"),
        inArray(schema.extensionTasks.status, ["queued", "opened"]),
      ),
    );
  await recomputeItemStatus(itemId);
  revalidatePath(`/items/${itemId}`);
  revalidatePath("/");
}

export type BulkEdit = { pricePercent?: number; binLocation?: string; costCents?: number; deleteItems?: boolean };

export async function bulkEditAction(itemIds: string[], edit: BulkEdit) {
  const user = await requireUser();
  const items = await ownedItems(user.id, itemIds);
  if (edit.deleteItems) {
    for (const i of items) {
      const photos = await db.select().from(schema.itemPhotos).where(eq(schema.itemPhotos.itemId, i.id));
      await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, i.id));
      await Promise.all(photos.map((p) => deleteFile(p.path)));
    }
  } else {
    for (const i of items) {
      await db
        .update(schema.inventoryItems)
        .set({
          ...(edit.pricePercent && i.priceCents ? { priceCents: Math.round(i.priceCents * (1 + edit.pricePercent / 100)) } : {}),
          ...(edit.binLocation !== undefined ? { binLocation: edit.binLocation } : {}),
          ...(edit.costCents !== undefined ? { costCents: edit.costCents } : {}),
          updatedAt: new Date(),
        })
        .where(eq(schema.inventoryItems.id, i.id));
    }
  }
  revalidatePath("/inventory");
  return { updated: items.length };
}

// ---------------- Sales ----------------

export async function recordSaleAction(form: FormData) {
  const user = await requireUser();
  const itemId = str(form, "itemId") || null;
  const marketplace = str(form, "marketplace");
  const gross = parseDollars(str(form, "gross"));
  if (!marketplace || gross == null) throw new Error("Marketplace and sale price are required");
  const fee = str(form, "fee");
  const res = await recordSale({
    userId: user.id,
    itemId,
    marketplace,
    grossCents: gross,
    platformFeeCents: fee ? parseDollars(fee) : null,
    shippingLabelCents: parseDollars(str(form, "shipping")) ?? 0,
    otherFeesCents: parseDollars(str(form, "otherFees")) ?? 0,
    orderId: str(form, "orderId") || null,
    buyer: str(form, "buyer") || null,
    soldAt: str(form, "saleDate") ? new Date(str(form, "saleDate")) : new Date(),
    source: "manual",
    needsReview: false,
  });
  revalidatePath("/sales");
  revalidatePath("/");
  if (itemId) revalidatePath(`/items/${itemId}`);
  return res;
}

/** Demo: pretend the item sold on a marketplace to see auto-delist in action. */
export async function simulateSaleAction(itemId: string, marketplace: string) {
  const user = await requireUser();
  const [item] = await ownedItems(user.id, [itemId]);
  if (!item) throw new Error("Item not found");
  const [listing] = await db
    .select()
    .from(schema.platformListings)
    .where(and(eq(schema.platformListings.itemId, itemId), eq(schema.platformListings.marketplace, marketplace)));
  const res = await recordSale({
    userId: user.id,
    itemId,
    marketplace,
    grossCents: listing?.priceCents ?? item.priceCents ?? 2000,
    shippingLabelCents: 0,
    orderId: `demo-${Date.now()}`,
    buyer: "demo_buyer",
    source: "mock",
  });
  revalidatePath(`/items/${itemId}`);
  revalidatePath("/");
  return res;
}

export async function updateSaleAction(saleId: string, form: FormData) {
  const user = await requireUser();
  await db
    .update(schema.sales)
    .set({
      grossCents: parseDollars(str(form, "gross")) ?? 0,
      platformFeeCents: parseDollars(str(form, "fee")) ?? 0,
      shippingLabelCents: parseDollars(str(form, "shipping")) ?? 0,
      otherFeesCents: parseDollars(str(form, "otherFees")) ?? 0,
      costCents: parseDollars(str(form, "cost")) ?? 0,
      shipStatus: str(form, "shipStatus") || "pending",
      notes: str(form, "notes"),
      needsReview: false,
      ...(str(form, "itemId") ? { itemId: str(form, "itemId") } : {}),
    })
    .where(and(eq(schema.sales.id, saleId), eq(schema.sales.userId, user.id)));
  revalidatePath("/sales");
  revalidatePath("/");
}

export async function setShipStatusAction(saleId: string, status: "pending" | "shipped" | "delivered") {
  const user = await requireUser();
  await db.update(schema.sales).set({ shipStatus: status }).where(and(eq(schema.sales.id, saleId), eq(schema.sales.userId, user.id)));
  revalidatePath("/");
  revalidatePath("/sales");
}

export async function deleteSaleAction(saleId: string) {
  const user = await requireUser();
  await deleteSale(user.id, saleId);
  revalidatePath("/sales");
  revalidatePath("/");
}

// ---------------- Expenses ----------------

export async function addExpenseAction(form: FormData) {
  const user = await requireUser();
  const category = str(form, "category") || "other";
  const miles = str(form, "miles");
  const rate = user.settings.mileageRateCents ?? 70;
  const amount = category === "mileage" && miles ? Math.round(Number(miles) * rate) : (parseDollars(str(form, "amount")) ?? 0);
  await db.insert(schema.expenses).values({
    userId: user.id,
    date: str(form, "date") || new Date().toISOString().slice(0, 10),
    category,
    description: str(form, "description"),
    amountCents: amount,
    miles: miles || null,
  });
  revalidatePath("/expenses");
}

export async function deleteExpenseAction(id: string) {
  const user = await requireUser();
  await db.delete(schema.expenses).where(and(eq(schema.expenses.id, id), eq(schema.expenses.userId, user.id)));
  revalidatePath("/expenses");
}

// ---------------- Automations ----------------

export async function toggleRuleAction(ruleId: string, enabled: boolean) {
  const user = await requireUser();
  await db
    .update(schema.automationRules)
    .set({ enabled })
    .where(and(eq(schema.automationRules.id, ruleId), eq(schema.automationRules.userId, user.id)));
  revalidatePath("/automations");
}

export async function updateRuleAction(ruleId: string, form: FormData) {
  const user = await requireUser();
  const num = (k: string) => (str(form, k) ? Number(str(form, k)) : undefined);
  const config: AutomationConfig = {
    minDaysListed: num("minDaysListed"),
    maxLikes: num("maxLikes"),
    dropPercent: num("dropPercent"),
    offerPercent: num("offerPercent"),
    intervalHours: num("intervalHours"),
  };
  await db
    .update(schema.automationRules)
    .set({ config, marketplaces: form.getAll("marketplaces").map(String).filter(isMarketplaceId) })
    .where(and(eq(schema.automationRules.id, ruleId), eq(schema.automationRules.userId, user.id)));
  revalidatePath("/automations");
}

export async function runRuleNowAction(ruleId: string) {
  const user = await requireUser();
  const msg = await runRuleNow(user.id, ruleId);
  revalidatePath("/automations");
  return msg;
}

// ---------------- Settings ----------------

export async function updateConnectionAction(marketplace: string, form: FormData) {
  const user = await requireUser();
  if (!isMarketplaceId(marketplace)) return;
  const conn = await getConnection(user.id, marketplace);
  const mode = str(form, "mode") as ConnectionMode;
  const allowed = MARKETPLACES[marketplace as MarketplaceId].modes;
  const settings: ConnectionSettings = {
    ...conn.settings,
    markupPercent: Number(str(form, "markupPercent") || 0),
    markupFlatCents: parseDollars(str(form, "markupFlat")) ?? 0,
    rounding: (str(form, "rounding") || "none") as ConnectionSettings["rounding"],
    autoDelist: form.get("autoDelist") === "on",
  };
  const nextMode = allowed.includes(mode) ? mode : conn.mode;
  await db
    .update(schema.marketplaceConnections)
    .set({
      mode: nextMode,
      settings,
      // Switching away from API mode doesn't need a sign-in.
      status: nextMode === "api" && marketplace === "ebay" && !conn.credentialsEnc ? "disconnected" : "connected",
    })
    .where(eq(schema.marketplaceConnections.id, conn.id));
  revalidatePath("/settings");
}

export async function disconnectAction(marketplace: string) {
  const user = await requireUser();
  if (!isMarketplaceId(marketplace)) return;
  const conn = await getConnection(user.id, marketplace);
  await db
    .update(schema.marketplaceConnections)
    .set({ credentialsEnc: null, status: "disconnected", username: null })
    .where(eq(schema.marketplaceConnections.id, conn.id));
  revalidatePath("/settings");
}

export async function saveTemplateAction(templateId: string | null, form: FormData) {
  const user = await requireUser();
  const values = {
    name: str(form, "name") || "Template",
    tone: str(form, "tone") || "friendly",
    style: str(form, "style") === "paragraph" ? "paragraph" : "bullets",
    footer: String(form.get("footer") ?? ""),
    extraInstructions: String(form.get("extraInstructions") ?? ""),
  };
  if (templateId) {
    await db
      .update(schema.listingTemplates)
      .set(values)
      .where(and(eq(schema.listingTemplates.id, templateId), eq(schema.listingTemplates.userId, user.id)));
  } else {
    await db.insert(schema.listingTemplates).values({ userId: user.id, ...values });
  }
  if (form.get("makeDefault") === "on" && templateId) {
    await db.update(schema.users).set({ settings: { ...user.settings, defaultTemplateId: templateId } }).where(eq(schema.users.id, user.id));
  }
  revalidatePath("/settings");
}

export async function deleteTemplateAction(templateId: string) {
  const user = await requireUser();
  await db.delete(schema.listingTemplates).where(and(eq(schema.listingTemplates.id, templateId), eq(schema.listingTemplates.userId, user.id)));
  revalidatePath("/settings");
}

export async function updateProfileAction(form: FormData) {
  const user = await requireUser();
  await db
    .update(schema.users)
    .set({
      name: str(form, "name"),
      settings: {
        ...user.settings,
        notifyPush: form.get("notifyPush") === "on",
        notifyEmail: form.get("notifyEmail") === "on",
        skuPrefix: str(form, "skuPrefix") || "GB",
        mileageRateCents: Math.round(Number(str(form, "mileageRate") || 0.7) * 100),
      },
    })
    .where(eq(schema.users.id, user.id));
  revalidatePath("/settings");
}

/** Creates a token for the browser extension. Shown once. */
export async function createExtensionTokenAction(): Promise<string> {
  const user = await requireUser();
  const token = `gb_${randomToken(24)}`;
  await db.insert(schema.apiTokens).values({ userId: user.id, name: "Browser extension", tokenHash: sha256(token) });
  await logActivity(user.id, "Created a browser extension token");
  revalidatePath("/settings");
  return token;
}

export async function revokeTokenAction(id: string) {
  const user = await requireUser();
  await db.delete(schema.apiTokens).where(and(eq(schema.apiTokens.id, id), eq(schema.apiTokens.userId, user.id)));
  revalidatePath("/settings");
}

export async function cancelExtensionTaskAction(id: string) {
  const user = await requireUser();
  await db
    .update(schema.extensionTasks)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(and(eq(schema.extensionTasks.id, id), eq(schema.extensionTasks.userId, user.id)));
  revalidatePath("/extension");
}

export async function markAllReadAction() {
  const user = await requireUser();
  await db
    .update(schema.notifications)
    .set({ readAt: new Date() })
    .where(and(eq(schema.notifications.userId, user.id), isNull(schema.notifications.readAt)));
  revalidatePath("/notifications");
}

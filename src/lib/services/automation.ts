import { and, eq, inArray, isNotNull, lte } from "drizzle-orm";
import { db, schema } from "@/db";
import type { AutomationRule } from "@/db/schema";
import { buildDraft, getAdapter, isMarketplaceId, MARKETPLACES, type MarketplaceId } from "@/lib/marketplaces";
import { MIN_DROP_PERCENT, nextDropPrice } from "@/lib/marketplaces/mapping";
import { formatCents } from "@/lib/money";
import { connectionMode, getConnection } from "./connections";
import { crosslist } from "./crosslist";
import { logActivity, notify } from "./notify";

const DAY = 86_400_000;

// How often each rule type runs when enabled (scheduled drops run every tick).
const DEFAULT_INTERVAL_HOURS: Record<string, number> = {
  relist_stale: 24,
  price_drop: 24,
  scheduled_drop: 0,
  share_closet: 8,
  offer_to_likers: 24,
};

function due(rule: AutomationRule, now = Date.now()) {
  const hours = rule.config.intervalHours ?? DEFAULT_INTERVAL_HOURS[rule.type] ?? 24;
  return !rule.lastRunAt || now - rule.lastRunAt.getTime() >= hours * 3_600_000 - 60_000;
}

/** Worker entry point: run every enabled, due rule for every user. */
export async function runDueRules(): Promise<void> {
  const rules = await db.select().from(schema.automationRules).where(eq(schema.automationRules.enabled, true));
  for (const rule of rules) {
    if (!due(rule)) continue;
    try {
      await runRule(rule);
    } catch (err) {
      await logActivity(rule.userId, `Automation "${rule.name}" failed: ${(err as Error).message}`, { ruleId: rule.id, level: "error" });
    }
  }
}

export async function runRuleNow(userId: string, ruleId: string): Promise<string> {
  const [rule] = await db
    .select()
    .from(schema.automationRules)
    .where(and(eq(schema.automationRules.id, ruleId), eq(schema.automationRules.userId, userId)));
  if (!rule) return "Rule not found";
  return runRule(rule);
}

async function runRule(rule: AutomationRule): Promise<string> {
  let msg: string;
  switch (rule.type) {
    case "scheduled_drop":
      msg = await scheduledDrops(rule);
      break;
    case "relist_stale":
      msg = await relistStale(rule);
      break;
    case "price_drop":
      msg = await priceDrop(rule);
      break;
    case "share_closet":
    case "offer_to_likers":
      msg = await demoOnly(rule);
      break;
    default:
      msg = "Unknown rule type";
  }
  await db.update(schema.automationRules).set({ lastRunAt: new Date() }).where(eq(schema.automationRules.id, rule.id));
  if (msg) await logActivity(rule.userId, `${rule.name}: ${msg}`, { ruleId: rule.id });
  return msg;
}

async function scheduledDrops(rule: AutomationRule): Promise<string> {
  const items = await db
    .select()
    .from(schema.inventoryItems)
    .where(
      and(
        eq(schema.inventoryItems.userId, rule.userId),
        isNotNull(schema.inventoryItems.scheduledListAt),
        lte(schema.inventoryItems.scheduledListAt, new Date()),
      ),
    );
  let n = 0;
  for (const item of items) {
    if (item.status === "sold") continue;
    await crosslist(rule.userId, [item.id], item.scheduledMarketplaces);
    await db.update(schema.inventoryItems).set({ scheduledListAt: null }).where(eq(schema.inventoryItems.id, item.id));
    n++;
  }
  if (n) await notify(rule.userId, { title: `Scheduled drop: ${n} item${n > 1 ? "s" : ""} published`, url: "/inventory" });
  return n ? `published ${n} scheduled item(s)` : "";
}

async function staleListings(rule: AutomationRule) {
  const markets = rule.marketplaces.filter(isMarketplaceId);
  if (!markets.length) return [];
  const cutoff = new Date(Date.now() - (rule.config.minDaysListed ?? 30) * DAY);
  const rows = await db
    .select()
    .from(schema.platformListings)
    .where(
      and(
        eq(schema.platformListings.userId, rule.userId),
        eq(schema.platformListings.status, "active"),
        inArray(schema.platformListings.marketplace, markets),
        lte(schema.platformListings.listedAt, cutoff),
      ),
    );
  // Only relist ones nobody's interested in (likes are a sign it'll sell as-is).
  return rows.filter((l) => rule.config.maxLikes == null || l.likes <= rule.config.maxLikes);
}

async function relistStale(rule: AutomationRule): Promise<string> {
  const stale = await staleListings(rule);
  let auto = 0;
  let queued = 0;
  for (const l of stale) {
    const m = l.marketplace as MarketplaceId;
    const conn = await getConnection(rule.userId, m);
    const mode = connectionMode(conn);
    if (mode === "extension") {
      await db.insert(schema.extensionTasks).values({ userId: rule.userId, itemId: l.itemId, marketplace: m, action: "relist", externalUrl: l.url });
      queued++;
      continue;
    }
    if (mode === "assisted" || !l.externalId) continue;
    const adapter = getAdapter(m, mode);
    const [item] = await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, l.itemId));
    const photos = await db.select().from(schema.itemPhotos).where(eq(schema.itemPhotos.itemId, l.itemId));
    try {
      await adapter.delist({ userId: rule.userId, connection: conn }, l.externalId);
      const res = await adapter.publish({ userId: rule.userId, connection: conn }, buildDraft(m, item, photos, conn.settings));
      await db
        .update(schema.platformListings)
        .set({ externalId: res.externalId, url: res.url, listedAt: new Date(), lastRelistAt: new Date(), likes: 0, updatedAt: new Date() })
        .where(eq(schema.platformListings.id, l.id));
      auto++;
    } catch (err) {
      await db
        .update(schema.platformListings)
        .set({ status: "error", errors: [`Relist failed: ${(err as Error).message}`] })
        .where(eq(schema.platformListings.id, l.id));
    }
  }
  if (queued) await notify(rule.userId, { title: `${queued} relist${queued > 1 ? "s" : ""} waiting for the extension`, url: "/extension" });
  return auto || queued ? `relisted ${auto}, queued ${queued} for the extension` : "";
}

async function priceDrop(rule: AutomationRule): Promise<string> {
  const pct = rule.config.dropPercent ?? 10;
  const minDays = rule.config.minDaysListed ?? 21;
  const stale = await staleListings({ ...rule, config: { ...rule.config, maxLikes: undefined } });
  const itemIds = [...new Set(stale.map((l) => l.itemId))];
  const manual: string[] = [];
  let dropped = 0;
  let noFloor = 0;
  for (const itemId of itemIds) {
    const [item] = await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, itemId));
    if (!item?.priceCents || item.status === "sold") continue;
    if (item.lastPriceDropAt && Date.now() - item.lastPriceDropAt.getTime() < minDays * DAY) continue;
    if (item.floorPriceCents == null) {
      noFloor++; // never drop an item without a "lowest you'll take"
      continue;
    }
    const next = nextDropPrice(item.priceCents, item.floorPriceCents, pct);
    if (next == null) continue; // at the floor, or the floor leaves less than a 10% drop
    await db.update(schema.inventoryItems).set({ priceCents: next, lastPriceDropAt: new Date() }).where(eq(schema.inventoryItems.id, itemId));
    const photos = await db.select().from(schema.itemPhotos).where(eq(schema.itemPhotos.itemId, itemId));
    for (const l of stale.filter((s) => s.itemId === itemId)) {
      const m = l.marketplace as MarketplaceId;
      const conn = await getConnection(rule.userId, m);
      const mode = connectionMode(conn);
      const draft = buildDraft(m, { ...item, priceCents: next }, photos, conn.settings);
      const adapter = getAdapter(m, mode);
      if ((mode === "api" || mode === "mock") && adapter.update && l.externalId) {
        await adapter.update({ userId: rule.userId, connection: conn }, l.externalId, draft).catch(() => null);
        await db.update(schema.platformListings).set({ priceCents: draft.priceCents }).where(eq(schema.platformListings.id, l.id));
      } else {
        manual.push(`${item.title || item.sku} → ${formatCents(draft.priceCents)} on ${MARKETPLACES[m].name}`);
      }
    }
    dropped++;
  }
  if (manual.length) {
    await notify(rule.userId, {
      title: `Update ${manual.length} price${manual.length > 1 ? "s" : ""} by hand`,
      body: manual.slice(0, 5).join("\n"),
      url: "/inventory",
    });
  }
  const parts = [
    dropped ? `dropped price ${Math.max(pct, MIN_DROP_PERCENT)}% on ${dropped} item(s)` : "",
    noFloor ? `skipped ${noFloor} item(s) with no floor set` : "",
  ];
  return parts.filter(Boolean).join("; ");
}

/**
 * Closet sharing and offers to likers only run against demo (mock) connections.
 * Doing this for real means automating Poshmark/Mercari/Depop accounts, which
 * their terms prohibit and which is the #1 way resellers get banned.
 */
async function demoOnly(rule: AutomationRule): Promise<string> {
  const markets = rule.marketplaces.filter(isMarketplaceId);
  const parts: string[] = [];
  for (const m of markets) {
    const conn = await getConnection(rule.userId, m);
    if (conn.mode !== "mock") {
      parts.push(`skipped ${MARKETPLACES[m].name} (only runs in demo mode)`);
      continue;
    }
    const listings = await db
      .select()
      .from(schema.platformListings)
      .where(and(eq(schema.platformListings.userId, rule.userId), eq(schema.platformListings.marketplace, m), eq(schema.platformListings.status, "active")));
    if (rule.type === "share_closet") {
      // Simulate a little engagement so the relist/likes logic has something to work with.
      for (const l of listings) {
        if (Math.random() < 0.3) await db.update(schema.platformListings).set({ likes: l.likes + 1 }).where(eq(schema.platformListings.id, l.id));
      }
      parts.push(`demo-shared ${listings.length} listing(s) on ${MARKETPLACES[m].name}`);
    } else {
      const liked = listings.filter((l) => l.likes > 0);
      parts.push(`demo-sent ${rule.config.offerPercent ?? 10}% offers on ${liked.length} liked listing(s) on ${MARKETPLACES[m].name}`);
    }
  }
  return parts.join("; ");
}

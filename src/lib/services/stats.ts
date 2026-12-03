import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { netProfitCents } from "@/lib/money";

export function startOfDay(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
export function startOfMonth(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export async function salesBetween(userId: string, from: Date, to: Date) {
  return db
    .select()
    .from(schema.sales)
    .where(and(eq(schema.sales.userId, userId), gte(schema.sales.saleDate, from), lt(schema.sales.saleDate, to)))
    .orderBy(desc(schema.sales.saleDate));
}

export function summarize(rows: Array<typeof schema.sales.$inferSelect>) {
  const revenue = rows.reduce((a, s) => a + s.grossCents, 0);
  const net = rows.reduce((a, s) => a + netProfitCents(s), 0);
  const fees = rows.reduce((a, s) => a + s.platformFeeCents + s.otherFeesCents, 0);
  const shipping = rows.reduce((a, s) => a + s.shippingLabelCents, 0);
  const cogs = rows.reduce((a, s) => a + s.costCents, 0);
  return { count: rows.length, revenue, net, fees, shipping, cogs };
}

export async function dashboard(userId: string) {
  const now = new Date();
  const tomorrow = new Date(startOfDay(now).getTime() + 86_400_000);
  const [today, month, recent, pending, statusCounts, ext, needsAction] = await Promise.all([
    salesBetween(userId, startOfDay(now), tomorrow),
    salesBetween(userId, startOfMonth(now), tomorrow),
    db.select().from(schema.sales).where(eq(schema.sales.userId, userId)).orderBy(desc(schema.sales.saleDate)).limit(6),
    db
      .select()
      .from(schema.sales)
      .where(and(eq(schema.sales.userId, userId), eq(schema.sales.shipStatus, "pending")))
      .orderBy(schema.sales.saleDate)
      .limit(20),
    db
      .select({ status: schema.inventoryItems.status, n: sql<number>`count(*)::int` })
      .from(schema.inventoryItems)
      .where(eq(schema.inventoryItems.userId, userId))
      .groupBy(schema.inventoryItems.status),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.extensionTasks)
      .where(and(eq(schema.extensionTasks.userId, userId), eq(schema.extensionTasks.status, "queued"))),
    db
      .select({
        itemId: schema.platformListings.itemId,
        marketplace: schema.platformListings.marketplace,
        errors: schema.platformListings.errors,
        url: schema.platformListings.url,
        title: schema.inventoryItems.title,
        sku: schema.inventoryItems.sku,
      })
      .from(schema.platformListings)
      .innerJoin(schema.inventoryItems, eq(schema.inventoryItems.id, schema.platformListings.itemId))
      .where(and(eq(schema.platformListings.userId, userId), eq(schema.platformListings.status, "needs_action")))
      .orderBy(desc(schema.platformListings.updatedAt)),
  ]);
  const counts = Object.fromEntries(statusCounts.map((r) => [r.status, r.n])) as Record<string, number>;
  // Sold elsewhere but still live here: the double-sell risk. Same test as the assist page.
  const toRemove = needsAction
    .filter((l) => l.errors.some((e) => /remove it|delist/i.test(e)))
    .map(({ itemId, marketplace, url, title, sku }) => ({ itemId, marketplace, url, title: title || sku }));
  return { today: summarize(today), month: summarize(month), recent, pending, counts, extensionQueued: ext[0]?.n ?? 0, toRemove };
}

/** Monthly P&L for a calendar year, including expenses. */
export async function profitAndLoss(userId: string, year: number) {
  const from = new Date(year, 0, 1);
  const to = new Date(year + 1, 0, 1);
  const [sales, expenses] = await Promise.all([
    salesBetween(userId, from, to),
    db
      .select()
      .from(schema.expenses)
      .where(
        and(
          eq(schema.expenses.userId, userId),
          gte(schema.expenses.date, from.toISOString().slice(0, 10)),
          lt(schema.expenses.date, to.toISOString().slice(0, 10)),
        ),
      ),
  ]);
  const months = Array.from({ length: 12 }, (_, m) => {
    const ms = sales.filter((s) => s.saleDate.getMonth() === m);
    const me = expenses.filter((e) => Number(e.date.slice(5, 7)) - 1 === m);
    const sum = summarize(ms);
    const exp = me.reduce((a, e) => a + e.amountCents, 0);
    return { month: m, ...sum, expenses: exp, profit: sum.net - exp };
  });
  const byMarket = new Map<string, ReturnType<typeof summarize>>();
  for (const m of new Set(sales.map((s) => s.marketplace))) byMarket.set(m, summarize(sales.filter((s) => s.marketplace === m)));
  const byCategory = new Map<string, number>();
  for (const e of expenses) byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + e.amountCents);
  const totals = summarize(sales);
  const totalExpenses = expenses.reduce((a, e) => a + e.amountCents, 0);
  const miles = expenses.reduce((a, e) => a + Number(e.miles ?? 0), 0);
  return { months, byMarket, byCategory, totals, totalExpenses, profit: totals.net - totalExpenses, miles };
}

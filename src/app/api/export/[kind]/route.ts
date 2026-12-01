import { desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { withUser } from "@/lib/api";
import { toCsv } from "@/lib/csv";
import { marketplaceName } from "@/lib/marketplaces/registry";
import { netProfitCents, roiPercent } from "@/lib/money";
import { profitAndLoss } from "@/lib/services/stats";

const $ = (c: number | null | undefined) => (c == null ? "" : (c / 100).toFixed(2));
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function csvResponse(name: string, body: string) {
  return new Response(body, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` },
  });
}

export const GET = withUser<{ params: Promise<{ kind: string }> }>(async (req, user, { params }) => {
  const { kind } = await params;
  const today = new Date().toISOString().slice(0, 10);

  if (kind === "inventory") {
    const items = await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.userId, user.id)).orderBy(desc(schema.inventoryItems.createdAt));
    const ids = items.map((i) => i.id);
    const listings = ids.length ? await db.select().from(schema.platformListings).where(inArray(schema.platformListings.itemId, ids)) : [];
    return csvResponse(
      `inventory-${today}.csv`,
      toCsv(
        items.map((i) => ({
          sku: i.sku,
          bin: i.binLocation,
          status: i.status,
          title: i.title,
          brand: i.brand,
          category: i.category,
          size: i.size,
          condition: i.condition,
          price: $(i.priceCents),
          cost: $(i.costCents),
          sourced_on: i.sourcingDate ?? "",
          sourced_from: i.sourceStore,
          listed_on: i.listedAt?.toISOString().slice(0, 10) ?? "",
          active_on: listings.filter((l) => l.itemId === i.id && l.status === "active").map((l) => marketplaceName(l.marketplace)).join("; "),
        })),
        ["sku", "bin", "status", "title", "brand", "category", "size", "condition", "price", "cost", "sourced_on", "sourced_from", "listed_on", "active_on"],
      ),
    );
  }

  if (kind === "sales") {
    const sales = await db.select().from(schema.sales).where(eq(schema.sales.userId, user.id)).orderBy(desc(schema.sales.saleDate));
    const ids = [...new Set(sales.map((s) => s.itemId).filter((x): x is string => !!x))];
    const items = ids.length ? await db.select().from(schema.inventoryItems).where(inArray(schema.inventoryItems.id, ids)) : [];
    return csvResponse(
      `sales-${today}.csv`,
      toCsv(
        sales.map((s) => {
          const item = items.find((i) => i.id === s.itemId);
          const roi = roiPercent(s);
          return {
            date: s.saleDate.toISOString().slice(0, 10),
            marketplace: marketplaceName(s.marketplace),
            sku: item?.sku ?? "",
            title: item?.title ?? "",
            order_id: s.orderId ?? "",
            gross: $(s.grossCents),
            platform_fees: $(s.platformFeeCents),
            shipping_label: $(s.shippingLabelCents),
            other_fees: $(s.otherFeesCents),
            cogs: $(s.costCents),
            net_profit: $(netProfitCents(s)),
            roi_percent: roi == null ? "" : roi.toFixed(1),
            ship_status: s.shipStatus,
          };
        }),
        ["date", "marketplace", "sku", "title", "order_id", "gross", "platform_fees", "shipping_label", "other_fees", "cogs", "net_profit", "roi_percent", "ship_status"],
      ),
    );
  }

  if (kind === "expenses") {
    const rows = await db.select().from(schema.expenses).where(eq(schema.expenses.userId, user.id)).orderBy(desc(schema.expenses.date));
    return csvResponse(
      `expenses-${today}.csv`,
      toCsv(
        rows.map((e) => ({ date: e.date, category: e.category, description: e.description, miles: e.miles ?? "", amount: $(e.amountCents) })),
        ["date", "category", "description", "miles", "amount"],
      ),
    );
  }

  if (kind === "pnl") {
    const year = Number(new URL(req.url).searchParams.get("year")) || new Date().getFullYear();
    const p = await profitAndLoss(user.id, year);
    const rows = p.months.map((m) => ({
      month: `${MONTHS[m.month]} ${year}`,
      sales: m.count,
      gross_revenue: $(m.revenue),
      platform_fees: $(m.fees),
      shipping_labels: $(m.shipping),
      cogs: $(m.cogs),
      net_from_sales: $(m.net),
      expenses: $(m.expenses),
      profit: $(m.profit),
    }));
    rows.push({
      month: `TOTAL ${year}`,
      sales: p.totals.count,
      gross_revenue: $(p.totals.revenue),
      platform_fees: $(p.totals.fees),
      shipping_labels: $(p.totals.shipping),
      cogs: $(p.totals.cogs),
      net_from_sales: $(p.totals.net),
      expenses: $(p.totalExpenses),
      profit: $(p.profit),
    });
    return csvResponse(`profit-and-loss-${year}.csv`, toCsv(rows));
  }

  return new Response("Unknown export", { status: 404 });
});

import { desc, eq, inArray } from "drizzle-orm";
import { Download } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { MARKETPLACE_IDS, MARKETPLACES } from "@/lib/marketplaces/registry";
import { PageHeader } from "@/components/ui";
import { SalesList } from "./list";

export default async function SalesPage() {
  const user = await requireUser();
  const sales = await db.select().from(schema.sales).where(eq(schema.sales.userId, user.id)).orderBy(desc(schema.sales.saleDate)).limit(500);
  const itemIds = [...new Set(sales.map((s) => s.itemId).filter((x): x is string => !!x))];
  const items = itemIds.length ? await db.select().from(schema.inventoryItems).where(inArray(schema.inventoryItems.id, itemIds)) : [];
  const unsold = await db
    .select({ id: schema.inventoryItems.id, title: schema.inventoryItems.title, sku: schema.inventoryItems.sku, status: schema.inventoryItems.status })
    .from(schema.inventoryItems)
    .where(eq(schema.inventoryItems.userId, user.id))
    .orderBy(desc(schema.inventoryItems.createdAt))
    .limit(300);

  return (
    <div>
      <PageHeader
        title="Sales"
        subtitle="Every sale, every fee, every dollar of profit."
        action={<a className="btn btn-sm" href="/api/export/sales"><Download size={16} /> CSV</a>}
      />
      <SalesList
        sales={sales.map((s) => ({
          ...s,
          saleDate: s.saleDate.toISOString(),
          createdAt: s.createdAt.toISOString(),
          itemTitle: items.find((i) => i.id === s.itemId)?.title ?? null,
        }))}
        items={unsold.filter((i) => i.status !== "sold")}
        markets={MARKETPLACE_IDS.map((m) => ({ id: m, name: MARKETPLACES[m].name }))}
      />
    </div>
  );
}

import { desc, eq } from "drizzle-orm";
import { Download, Trash2 } from "lucide-react";
import { db, schema } from "@/db";
import { EXPENSE_CATEGORIES } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { formatCents } from "@/lib/money";
import { Empty, PageHeader } from "@/components/ui";
import { addExpenseAction, deleteExpenseAction } from "../actions";

const LABEL: Record<string, string> = {
  shipping_supplies: "Shipping supplies",
  mileage: "Mileage",
  subscriptions: "Subscriptions",
  inventory_sourcing_fees: "Sourcing fees",
  equipment: "Equipment",
  advertising: "Advertising / promoted",
  other: "Other",
};

export default async function ExpensesPage() {
  const user = await requireUser();
  const rows = await db.select().from(schema.expenses).where(eq(schema.expenses.userId, user.id)).orderBy(desc(schema.expenses.date)).limit(500);
  const rate = (user.settings.mileageRateCents ?? 70) / 100;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Expenses"
        subtitle="Supplies, mileage, subscriptions: everything that lowers your tax bill."
        action={<a className="btn btn-sm" href="/api/export/expenses"><Download size={16} /> CSV</a>}
      />
      <form action={addExpenseAction} className="card grid grid-cols-2 gap-3 p-4 sm:grid-cols-5">
        <div><label className="label">Date</label><input name="date" type="date" className="input" defaultValue={new Date().toISOString().slice(0, 10)} /></div>
        <div>
          <label className="label">Category</label>
          <select name="category" className="input">
            {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{LABEL[c]}</option>)}
          </select>
        </div>
        <div><label className="label">Amount</label><input name="amount" className="input" inputMode="decimal" placeholder="$" /></div>
        <div><label className="label">Miles (if mileage)</label><input name="miles" className="input" inputMode="decimal" placeholder={`× $${rate.toFixed(2)}`} /></div>
        <div className="col-span-2 sm:col-span-1"><label className="label">What for</label><input name="description" className="input" placeholder="Poly mailers" /></div>
        <button className="btn btn-primary col-span-2 sm:col-span-5">Add expense</button>
      </form>
      {rows.length === 0 ? (
        <Empty title="No expenses yet">Log mailers, tape, mileage to thrift stores, and subscriptions.</Empty>
      ) : (
        <div className="card divide-y divide-[var(--border)]">
          {rows.map((e) => (
            <div key={e.id} className="flex items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{e.description || LABEL[e.category] || e.category}</div>
                <div className="muted text-xs">{e.date} · {LABEL[e.category] ?? e.category}{e.miles ? ` · ${e.miles} mi` : ""}</div>
              </div>
              <div className="text-sm font-semibold tabular-nums">{formatCents(e.amountCents)}</div>
              <form action={deleteExpenseAction.bind(null, e.id)}>
                <button className="btn btn-sm btn-danger" aria-label="Delete expense"><Trash2 size={14} /></button>
              </form>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

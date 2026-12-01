import Link from "next/link";
import { Download } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { profitAndLoss } from "@/lib/services/stats";
import { formatCents } from "@/lib/money";
import { marketplaceName } from "@/lib/marketplaces/registry";
import { PageHeader, Stat } from "@/components/ui";
import { MonthlyChart } from "./chart";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const user = await requireUser();
  const thisYear = new Date().getFullYear();
  const year = Number((await searchParams).year) || thisYear;
  const pnl = await profitAndLoss(user.id, year);
  const cat = (k: string) => pnl.byCategory.get(k) ?? 0;
  const markets = Array.from(pnl.byMarket.entries()).sort((a, b) => b[1].revenue - a[1].revenue);

  // Rough Schedule C buckets. Not tax advice: confirm with a tax pro.
  const scheduleC: Array<[string, number]> = [
    ["Gross receipts (line 1)", pnl.totals.revenue],
    ["Cost of goods sold (line 4)", pnl.totals.cogs],
    ["Commissions & platform fees (line 10)", pnl.totals.fees],
    ["Shipping labels (other expenses)", pnl.totals.shipping],
    ["Car & truck: mileage (line 9)", cat("mileage")],
    ["Supplies (line 22)", cat("shipping_supplies") + cat("equipment")],
    ["Advertising (line 8)", cat("advertising")],
    ["Other: subscriptions, sourcing fees (line 27a)", cat("subscriptions") + cat("inventory_sourcing_fees") + cat("other")],
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Reports"
        subtitle={`Profit & loss for ${year}`}
        action={
          <a className="btn btn-sm" href={`/api/export/pnl?year=${year}`}>
            <Download size={16} /> P&amp;L CSV
          </a>
        }
      />
      <div className="flex gap-2">
        {[thisYear - 2, thisYear - 1, thisYear].map((y) => (
          <Link
            key={y}
            href={`/reports?year=${y}`}
            className={`rounded-full border px-3 py-1.5 text-sm font-medium ${y === year ? "border-crust-500 bg-crust-500 text-white" : "border-app"}`}
          >
            {y}
          </Link>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Revenue" value={formatCents(pnl.totals.revenue)} sub={`${pnl.totals.count} sales`} />
        <Stat label="Net from sales" value={formatCents(pnl.totals.net)} sub="after fees, shipping, COGS" />
        <Stat label="Expenses" value={formatCents(pnl.totalExpenses)} sub={pnl.miles ? `incl. ${pnl.miles.toFixed(0)} miles` : undefined} />
        <Stat label="Profit" value={formatCents(pnl.profit)} tone={pnl.profit >= 0 ? "good" : "bad"} />
      </div>
      <div className="card p-4">
        <h2 className="mb-2 font-bold">By month</h2>
        <MonthlyChart data={pnl.months} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card p-4">
          <h2 className="mb-2 font-bold">By marketplace</h2>
          {markets.length === 0 ? (
            <p className="muted text-sm">No sales in {year}.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="muted text-left text-xs">
                <tr>
                  <th className="py-1">Where</th>
                  <th>Sales</th>
                  <th className="text-right">Revenue</th>
                  <th className="text-right">Fees</th>
                  <th className="text-right">Net</th>
                </tr>
              </thead>
              <tbody>
                {markets.map(([m, s]) => (
                  <tr key={m} className="border-t border-app">
                    <td className="py-2">{marketplaceName(m)}</td>
                    <td>{s.count}</td>
                    <td className="text-right tabular-nums">{formatCents(s.revenue)}</td>
                    <td className="text-right tabular-nums">{formatCents(s.fees)}</td>
                    <td className="text-right tabular-nums">{formatCents(s.net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="card p-4">
          <h2 className="mb-1 font-bold">Tax summary</h2>
          <p className="muted mb-2 text-xs">Rough Schedule C buckets to hand your tax preparer. Not tax advice.</p>
          <table className="w-full text-sm">
            <tbody>
              {scheduleC.map(([label, v]) => (
                <tr key={label} className="border-t border-app first:border-0">
                  <td className="py-2">{label}</td>
                  <td className="text-right tabular-nums">{formatCents(v)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-app font-bold">
                <td className="py-2">Net profit</td>
                <td className="text-right tabular-nums">{formatCents(pnl.profit)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

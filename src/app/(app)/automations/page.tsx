import { desc, eq, isNotNull, and } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { MARKETPLACES, MARKETPLACE_IDS } from "@/lib/marketplaces/registry";
import { PageHeader } from "@/components/ui";
import { RuleCard } from "./rule";

const DESCRIPTIONS: Record<string, string> = {
  relist_stale:
    "Ends and re-posts listings that have sat too long with few likes, so they look fresh in search. eBay/Shopify/demo run automatically; Poshmark/Mercari/Depop go to the extension queue.",
  price_drop: "Cuts the price by a percentage (at least 10%, the smallest drop Grailed and Poshmark notify likers about) on items listed longer than N days, never below your \"lowest you'll take\" price. Items with no \"lowest you'll take\" are skipped.",
  scheduled_drop: "Publishes items at the date/time you set on them (the \"Scheduled drop\" field on an item).",
  share_closet:
    "DEMO ONLY. Real closet sharing means automating your Poshmark account, which breaks their rules and is the #1 way resellers get banned. Runs only on marketplaces in demo mode.",
  offer_to_likers: "DEMO ONLY, for the same reason. Runs only on marketplaces in demo mode.",
};

export default async function AutomationsPage() {
  const user = await requireUser();
  const [rules, log] = await Promise.all([
    db.select().from(schema.automationRules).where(eq(schema.automationRules.userId, user.id)).orderBy(schema.automationRules.createdAt),
    db
      .select()
      .from(schema.activityLog)
      .where(and(eq(schema.activityLog.userId, user.id), isNotNull(schema.activityLog.ruleId)))
      .orderBy(desc(schema.activityLog.createdAt))
      .limit(30),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Automations" subtitle="Run in the cloud every 15 minutes, even when your phone is off." />
      {rules.map((r) => (
        <RuleCard
          key={r.id}
          rule={{ id: r.id, type: r.type, name: r.name, enabled: r.enabled, marketplaces: r.marketplaces, config: r.config, lastRunAt: r.lastRunAt?.toISOString() ?? null }}
          description={DESCRIPTIONS[r.type] ?? ""}
          markets={MARKETPLACE_IDS.filter((m) => MARKETPLACES[m].listsItems).map((m) => ({ id: m, name: MARKETPLACES[m].name }))}
        />
      ))}
      <div className="card p-4">
        <h2 className="mb-2 font-bold">Recent runs</h2>
        {log.length === 0 ? (
          <p className="muted text-sm">Nothing yet.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {log.map((l) => (
              <li key={l.id} className={l.level === "error" ? "text-red-600" : ""}>
                <span className="muted text-xs">{l.createdAt.toLocaleString()}</span> · {l.message}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// Background worker: runs in the cloud next to the web app, even when your phone is off.
//   npm run worker
import "dotenv/config";
import { PgBoss } from "pg-boss";
import { db, schema } from "@/db";
import { runDueRules } from "@/lib/services/automation";
import { imapConfigured, pollSaleEmails } from "./imap";
import { syncApiSales } from "./api-sync";

const JOBS = {
  automations: "*/15 * * * *",
  "email-sales": "*/5 * * * *",
  "api-sales": "*/10 * * * *",
} as const;

async function handle(name: keyof typeof JOBS) {
  const started = Date.now();
  if (name === "automations") await runDueRules();
  if (name === "api-sales") await syncApiSales();
  if (name === "email-sales") {
    if (!imapConfigured()) return;
    // Single-owner app: sale emails belong to the account owner.
    const [owner] = await db.select().from(schema.users).orderBy(schema.users.createdAt).limit(1);
    if (owner) {
      const c = await pollSaleEmails(owner.id);
      if (c.sale) console.log(`[email-sales] recorded ${c.sale} sale(s)`);
    }
  }
  console.log(`[${name}] done in ${Date.now() - started}ms`);
}

async function main() {
  const boss = new PgBoss(process.env.DATABASE_URL!);
  boss.on("error", (e) => console.error("[pg-boss]", e));
  await boss.start();
  for (const [name, cron] of Object.entries(JOBS) as Array<[keyof typeof JOBS, string]>) {
    await boss.createQueue(name);
    await boss.schedule(name, cron);
    await boss.work(name, async () => {
      try {
        await handle(name);
      } catch (err) {
        console.error(`[${name}] failed`, err);
        throw err;
      }
    });
  }
  console.log("GetBready worker running:", Object.entries(JOBS).map(([n, c]) => `${n} (${c})`).join(", "));
  // Run automations once at startup so a fresh deploy doesn't wait 15 minutes.
  await handle("automations").catch((e) => console.error(e));

  const stop = async () => {
    await boss.stop({ graceful: true });
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

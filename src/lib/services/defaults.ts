import { eq } from "drizzle-orm";
import { db, schema } from "@/db";

/** Starter template + automation rules (all automations start OFF). */
export async function seedDefaults(userId: string) {
  const [tpl] = await db
    .insert(schema.listingTemplates)
    .values({
      userId,
      name: "Default",
      tone: "friendly and confident",
      style: "bullets",
      footer: "Ships within 1–2 business days with tracking. Message me for measurements or more photos.",
    })
    .returning();
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
  await db.update(schema.users).set({ settings: { ...user.settings, defaultTemplateId: tpl.id } }).where(eq(schema.users.id, userId));

  await db.insert(schema.automationRules).values([
    {
      userId,
      type: "relist_stale",
      name: "Relist stale listings",
      marketplaces: ["ebay", "mercari", "depop"],
      config: { minDaysListed: 30, maxLikes: 3 },
    },
    {
      userId,
      type: "price_drop",
      name: "Drop price on slow movers",
      marketplaces: ["poshmark", "mercari", "ebay", "depop"],
      config: { minDaysListed: 21, dropPercent: 10 },
    },
    { userId, type: "scheduled_drop", name: "Publish scheduled listings", marketplaces: [], config: {}, enabled: true },
    {
      userId,
      type: "share_closet",
      name: "Share closet (demo only)",
      marketplaces: ["poshmark"],
      config: { intervalHours: 8 },
    },
    {
      userId,
      type: "offer_to_likers",
      name: "Send offers to likers (demo only)",
      marketplaces: ["poshmark", "mercari", "depop"],
      config: { offerPercent: 10, minDaysListed: 3 },
    },
  ]);
}

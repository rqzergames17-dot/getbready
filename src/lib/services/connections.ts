import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { MarketplaceConnection } from "@/db/schema";
import { defaultMode, MARKETPLACE_IDS, type ConnectionMode, type MarketplaceId } from "@/lib/marketplaces/registry";

export async function ensureConnections(userId: string): Promise<MarketplaceConnection[]> {
  const existing = await db.select().from(schema.marketplaceConnections).where(eq(schema.marketplaceConnections.userId, userId));
  const have = new Set(existing.map((c) => c.marketplace));
  const missing = MARKETPLACE_IDS.filter((id) => !have.has(id));
  if (missing.length) {
    await db
      .insert(schema.marketplaceConnections)
      .values(
        missing.map((id) => {
          const mode = defaultMode(id);
          return {
            userId,
            marketplace: id,
            mode,
            // Mock/assisted/extension need no sign-in. API mode needs the OAuth step.
            status: mode === "api" && id === "ebay" ? "disconnected" : "connected",
            settings: { autoDelist: true, rounding: "none" as const },
          };
        }),
      )
      .onConflictDoNothing();
    return db.select().from(schema.marketplaceConnections).where(eq(schema.marketplaceConnections.userId, userId));
  }
  return existing;
}

export async function getConnection(userId: string, market: MarketplaceId): Promise<MarketplaceConnection> {
  const [c] = await db
    .select()
    .from(schema.marketplaceConnections)
    .where(and(eq(schema.marketplaceConnections.userId, userId), eq(schema.marketplaceConnections.marketplace, market)));
  if (c) return c;
  const all = await ensureConnections(userId);
  return all.find((x) => x.marketplace === market)!;
}

export function connectionMode(c: MarketplaceConnection): ConnectionMode {
  return c.mode as ConnectionMode;
}

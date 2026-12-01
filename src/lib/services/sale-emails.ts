import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { MARKETPLACES, MARKETPLACE_IDS, type MarketplaceId } from "@/lib/marketplaces/registry";
import { parseDollars } from "@/lib/money";
import { recordSale } from "./sales";

// Reads "you made a sale" emails and turns them into sales.
//
// Honest caveat: marketplaces don't publish their email formats and change
// them without notice. The parser is deliberately loose (sender domain + sale
// wording + first dollar amount + quoted title), and anything it can't match
// confidently is saved as a sale marked "needs review" instead of guessed.

export type ParsedSaleEmail = {
  marketplace: MarketplaceId;
  title: string | null;
  priceCents: number | null;
  orderId: string | null;
};

const SALE_WORDS = /(you made a sale|you sold|item sold|has sold|just sold|sold!|new order|order confirmed|order received|congrats.*sale|you've got a sale|it's sold|someone bought)/i;
const NOT_SALE = /(offer|price drop|liked|is now available|shipping label reminder|review|payout|cash out|has been delivered|delivered|feedback|watchers|listing ended|unsold)/i;

export function marketplaceFromSender(from: string): MarketplaceId | null {
  const domain = from.toLowerCase().match(/@([a-z0-9.-]+)/)?.[1] ?? "";
  for (const id of MARKETPLACE_IDS) {
    if (MARKETPLACES[id].saleEmailFrom.some((d) => domain === d || domain.endsWith(`.${d}`))) return id;
  }
  return null;
}

export function parseSaleEmail(e: { from: string; subject: string; text: string }): ParsedSaleEmail | null {
  const marketplace = marketplaceFromSender(e.from);
  if (!marketplace) return null;
  const subject = e.subject.trim();
  const head = `${subject}\n${e.text.slice(0, 400)}`;
  if (!SALE_WORDS.test(head)) return null;
  if (NOT_SALE.test(subject) && !/sold|sale|order/i.test(subject.replace(NOT_SALE, ""))) return null;

  const body = e.text.replace(/\r/g, "");
  // Prefer amounts labelled as price/total/earnings; otherwise the first $ amount.
  const labelled = body.match(/(?:price|total|sold for|order total|subtotal|item price|you(?:'ll)? earn(?:ed)?)[^$\n]{0,30}\$\s?([\d,]+(?:\.\d{2})?)/i);
  const anyAmount = `${subject}\n${body}`.match(/\$\s?([\d,]+(?:\.\d{2})?)/);
  const priceCents = parseDollars((labelled ?? anyAmount)?.[1] ?? null);

  const quoted = `${subject}\n${body}`.match(/[“"]([^”"\n]{6,120})[”"]/);
  const labelledTitle = body.match(/^(?:item|title|listing)\s*:\s*(.{4,120})$/im);
  const subjectTitle = subject.match(/(?:sold|sale)[:!\s-]+(.{6,120})$/i);
  const title = (quoted?.[1] ?? labelledTitle?.[1] ?? subjectTitle?.[1] ?? null)?.trim() ?? null;

  const orderId = body.match(/order\s*(?:#|number|no\.?|id)\s*:?\s*([A-Z0-9][A-Z0-9-]{4,30})/i)?.[1] ?? null;
  return { marketplace, title, priceCents, orderId };
}

const tokens = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 1),
  );

/** Jaccard similarity of word sets: 1 = same words, 0 = nothing shared. */
export function titleSimilarity(a: string, b: string): number {
  const A = tokens(a);
  const B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Find the live listing an email is about. Returns null unless the match is clear. */
export async function matchItem(userId: string, p: ParsedSaleEmail): Promise<string | null> {
  const listings = await db
    .select({ itemId: schema.platformListings.itemId, price: schema.platformListings.priceCents })
    .from(schema.platformListings)
    .where(
      and(
        eq(schema.platformListings.userId, userId),
        eq(schema.platformListings.marketplace, p.marketplace),
        inArray(schema.platformListings.status, ["active", "pending", "needs_action"]),
      ),
    );
  if (!listings.length) return null;
  const items = await db
    .select({ id: schema.inventoryItems.id, title: schema.inventoryItems.title })
    .from(schema.inventoryItems)
    .where(inArray(schema.inventoryItems.id, listings.map((l) => l.itemId)));

  const scored = items
    .map((i) => {
      const l = listings.find((x) => x.itemId === i.id)!;
      let score = p.title ? titleSimilarity(p.title, i.title) : 0;
      if (p.priceCents && l.price && Math.abs(l.price - p.priceCents) <= 100) score += 0.15;
      return { id: i.id, score };
    })
    .sort((a, b) => b.score - a.score);
  const [best, second] = scored;
  if (!best || best.score < 0.45) return null;
  if (second && best.score - second.score < 0.1) return null; // ambiguous: let a human pick
  return best.id;
}

export type IncomingEmail = { messageId: string; from: string; subject: string; text: string; date: Date };

/** Process one email. Safe to call repeatedly: each message is handled once. */
export async function handleSaleEmail(userId: string, e: IncomingEmail): Promise<"sale" | "ignored" | "duplicate"> {
  const [seen] = await db.select().from(schema.emailEvents).where(eq(schema.emailEvents.messageId, e.messageId));
  if (seen) return "duplicate";
  const parsed = parseSaleEmail(e);
  const [event] = await db
    .insert(schema.emailEvents)
    .values({ userId, messageId: e.messageId, fromAddress: e.from, subject: e.subject.slice(0, 500), marketplace: parsed?.marketplace ?? null, parsed, receivedAt: e.date })
    .onConflictDoNothing()
    .returning();
  if (!event) return "duplicate";
  if (!parsed) return "ignored";

  const itemId = await matchItem(userId, parsed);
  const res = await recordSale({
    userId,
    itemId,
    marketplace: parsed.marketplace,
    grossCents: parsed.priceCents ?? 0,
    orderId: parsed.orderId ?? `email:${e.messageId}`,
    soldAt: e.date,
    source: "email",
    needsReview: !itemId || !parsed.priceCents,
    notes: `From email: ${e.subject}`.slice(0, 300),
  });
  await db.update(schema.emailEvents).set({ saleId: res.saleId }).where(eq(schema.emailEvents.id, event.id));
  return "sale";
}

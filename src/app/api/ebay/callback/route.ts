import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { encryptJson } from "@/lib/crypto";
import { ebayExchangeCode } from "@/lib/marketplaces/adapters/ebay";
import { getConnection } from "@/lib/services/connections";
import { logActivity } from "@/lib/services/notify";

// Set this URL as the "auth accepted URL" of your RuName in the eBay developer portal.
export async function GET(req: Request) {
  const user = await requireUser();
  const url = new URL(req.url);
  const jar = await cookies();
  const expected = jar.get("ebay_oauth_state")?.value;
  jar.delete("ebay_oauth_state");
  const base = process.env.APP_URL || url.origin;
  const code = url.searchParams.get("code");
  if (!code || !expected || url.searchParams.get("state") !== expected) return NextResponse.redirect(`${base}/settings?ebay=error`);
  try {
    const tokens = await ebayExchangeCode(code);
    const conn = await getConnection(user.id, "ebay");
    await db
      .update(schema.marketplaceConnections)
      .set({ credentialsEnc: encryptJson(tokens), status: "connected", mode: "api" })
      .where(eq(schema.marketplaceConnections.id, conn.id));
    await logActivity(user.id, "Connected eBay account", { marketplace: "ebay" });
    return NextResponse.redirect(`${base}/settings?ebay=connected`);
  } catch (err) {
    console.error(err);
    return NextResponse.redirect(`${base}/settings?ebay=error`);
  }
}

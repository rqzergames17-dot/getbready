import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth";
import { randomToken } from "@/lib/crypto";
import { apiConfigured } from "@/lib/marketplaces/registry";
import { ebayAuthorizeUrl } from "@/lib/marketplaces/adapters/ebay";

export async function GET() {
  await requireUser();
  if (!apiConfigured("ebay")) return NextResponse.json({ error: "Set EBAY_CLIENT_ID, EBAY_CLIENT_SECRET and EBAY_RU_NAME first" }, { status: 400 });
  const state = randomToken(16);
  (await cookies()).set("ebay_oauth_state", state, { httpOnly: true, sameSite: "lax", maxAge: 600, path: "/" });
  return NextResponse.redirect(ebayAuthorizeUrl(state));
}

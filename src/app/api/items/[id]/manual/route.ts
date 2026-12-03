import { NextResponse } from "next/server";
import { withUser } from "@/lib/api";
import { applyManualForItem, manualPromptForItem } from "@/lib/services/ai";

type Ctx = { params: Promise<{ id: string }> };

// Free mode. GET = the prompt to paste into the Claude app. POST { text } = apply Claude's reply.
export const GET = withUser<Ctx>(async (_req, user, { params }) => {
  return NextResponse.json({ prompt: await manualPromptForItem(user, (await params).id) });
});

export const POST = withUser<Ctx>(async (req, user, { params }) => {
  const { text } = (await req.json()) as { text?: string };
  try {
    const g = await applyManualForItem(user, (await params).id, text ?? "");
    return NextResponse.json({ ok: true, styleCode: g.style_code, pricing: { low: g.price_low_usd, high: g.price_high_usd, why: g.pricing_rationale } });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
});

import { NextResponse } from "next/server";
import { withUser } from "@/lib/api";
import { generateForItem } from "@/lib/services/ai";

export const maxDuration = 120;

export const POST = withUser<{ params: Promise<{ id: string }> }>(async (req, user, { params }) => {
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as { overwrite?: boolean; templateId?: string; hint?: string };
  try {
    const g = await generateForItem(user, id, body);
    return NextResponse.json({ ok: true, mock: g.mock, pricing: { low: g.price_low_usd, high: g.price_high_usd, why: g.pricing_rationale } });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
});

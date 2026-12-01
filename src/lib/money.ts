export function formatCents(cents: number | null | undefined, opts: { sign?: boolean } = {}): string {
  if (cents == null) return "—";
  const v = cents / 100;
  const s = v.toLocaleString("en-US", { style: "currency", currency: "USD" });
  return opts.sign && cents > 0 ? `+${s}` : s;
}

/** Parse "12.50", "$12", "12" into cents. Returns null for empty/invalid. */
export function parseDollars(input: string | number | null | undefined): number | null {
  if (input == null) return null;
  if (typeof input === "number") return Number.isFinite(input) ? Math.round(input * 100) : null;
  const cleaned = input.replace(/[$,\s]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

export type ProfitInput = {
  grossCents: number;
  platformFeeCents: number;
  shippingLabelCents: number;
  otherFeesCents: number;
  costCents: number;
};

export function netProfitCents(s: ProfitInput): number {
  return s.grossCents - s.platformFeeCents - s.shippingLabelCents - s.otherFeesCents - s.costCents;
}

/** ROI as a percentage of cost. Null when cost is zero (ROI is undefined). */
export function roiPercent(s: ProfitInput): number | null {
  if (s.costCents <= 0) return null;
  return (netProfitCents(s) / s.costCents) * 100;
}

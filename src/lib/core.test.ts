import { describe, expect, it } from "vitest";
import { applyPriceRules, fitText, mapCategory, mapCondition, normalizeSize } from "./marketplaces/mapping";
import { estimateFeesCents } from "./marketplaces/registry";
import { netProfitCents, parseDollars, roiPercent } from "./money";
import { toCsv } from "./csv";
import { parseSaleEmail, titleSimilarity } from "./services/sale-emails";
import { manualPrompt, parseManualListing } from "./ai/listing";

describe("money", () => {
  it("parses dollars to cents", () => {
    expect(parseDollars("$1,234.56")).toBe(123456);
    expect(parseDollars("12")).toBe(1200);
    expect(parseDollars("")).toBeNull();
    expect(parseDollars("abc")).toBeNull();
  });

  it("computes net profit and ROI", () => {
    const s = { grossCents: 5000, platformFeeCents: 1000, shippingLabelCents: 500, otherFeesCents: 0, costCents: 1000 };
    expect(netProfitCents(s)).toBe(2500);
    expect(roiPercent(s)).toBe(250);
    expect(roiPercent({ ...s, costCents: 0 })).toBeNull();
  });
});

describe("pricing rules", () => {
  it("applies markup and rounding", () => {
    expect(applyPriceRules(2000, { markupPercent: 10 })).toBe(2200);
    expect(applyPriceRules(2340, { rounding: "99" })).toBe(2399);
    expect(applyPriceRules(2400, { rounding: "99" })).toBe(2499);
    expect(applyPriceRules(2301, { rounding: "whole" })).toBe(2400);
    expect(applyPriceRules(2100, { rounding: "5" })).toBe(2500);
    expect(applyPriceRules(2000, { markupFlatCents: 300 })).toBe(2300);
    expect(applyPriceRules(2000)).toBe(2000);
  });

  it("estimates fees, including flat fee under a threshold", () => {
    expect(estimateFeesCents("poshmark", 1000)).toBe(295);
    expect(estimateFeesCents("poshmark", 5000)).toBe(1000);
    expect(estimateFeesCents("vinted", 5000)).toBe(0);
  });
});

describe("mapping", () => {
  it("normalizes sizes", () => {
    expect(normalizeSize("medium")).toBe("M");
    expect(normalizeSize("xl")).toBe("XL");
    expect(normalizeSize("US 9.5")).toBe("9.5");
    expect(normalizeSize("32x30")).toBe("32x30");
  });

  it("maps categories per marketplace without leaking top-level renames into subtypes", () => {
    expect(mapCategory("depop", "Women > Tops > Hoodies & Sweatshirts", "women")).toBe("Womenswear > Tops > Hoodies");
    expect(mapCategory("poshmark", "Women > Bottoms > Jeans", "women")).toBe("Women > Jeans");
    expect(mapCategory("poshmark", "Women > Activewear > Bottoms", "women")).toBe("Women > Activewear > Bottoms");
    expect(mapCategory("poshmark", "Men > Outerwear > Jackets", "men")).toBe("Men > Jackets & Coats > Jackets");
  });

  it("maps conditions", () => {
    expect(mapCondition("ebay", "nwt")).toBe("NEW");
    expect(mapCondition("depop", "good")).toBe("Used - Good");
    expect(mapCondition("poshmark", "excellent")).toBe("Not New With Tags");
  });

  it("cuts titles at a word boundary", () => {
    const t = fitText("Vintage Patagonia Synchilla Snap-T Fleece Pullover Teal Purple Men's Large Retro", 40);
    expect(t.length).toBeLessThanOrEqual(40);
    expect(t.endsWith(" ")).toBe(false);
    expect("Vintage Patagonia Synchilla Snap-T Fleece Pullover".startsWith(t)).toBe(true);
  });
});

describe("csv", () => {
  it("quotes and neutralizes formulas", () => {
    const out = toCsv([{ a: 'He said "hi", ok', b: "=SUM(A1)", c: "-12.50" }]);
    expect(out.split("\r\n")[1]).toBe(`"He said ""hi"", ok",'=SUM(A1),-12.50`);
  });
});

describe("free mode: pasted Claude reply", () => {
  const reply = `Here's your listing:
\`\`\`json
{
  "title": "Nike Air Force 1 Low White Men's 10",
  "description": "Classic AF1s.\\n• Size 10",
  "brand": "Nike",
  "gender": "Men",
  "category_top": "shoes",
  "category_sub": "sneakers",
  "size": "10",
  "color": "White",
  "material": "Leather",
  "condition": "Good",
  "condition_notes": "Light creasing",
  "style_tags": ["af1", "streetwear"],
  "measurements": [],
  "suggested_price_usd": "$48",
  "price_low_usd": 40,
  "price_high_usd": 55,
  "pricing_rationale": "Common shoe in good shape.",
  "low_confidence_fields": []
}
\`\`\``;

  it("fills a listing from a chatty, fenced, slightly messy reply", () => {
    const g = parseManualListing(reply);
    expect(g.title).toBe("Nike Air Force 1 Low White Men's 10");
    expect(g.gender).toBe("men");
    expect(g.category).toBe("Men > Shoes > Sneakers");
    expect(g.condition).toBe("good");
    expect(g.suggested_price_usd).toBe(48);
    expect(g.description).toContain("Condition notes: Light creasing");
  });

  it("gives a plain-English error for junk", () => {
    expect(() => parseManualListing("sorry, I can't see the photos")).toThrow(/whole reply/);
    expect(() => parseManualListing('{ "title": "cut off')).toThrow(/whole reply/);
    expect(() => parseManualListing('{ "title": "x", "description": }')).toThrow(/cut off/);
  });

  it("puts the JSON keys and categories in the prompt", () => {
    const p = manualPrompt(null, "small stain");
    expect(p).toContain('"suggested_price_usd"');
    expect(p).toContain("Hoodies & Sweatshirts");
    expect(p).toContain("small stain");
  });
});

describe("sale email parsing", () => {
  it("parses a sale email", () => {
    const p = parseSaleEmail({
      from: "Poshmark <orders@poshmark.com>",
      subject: 'Congrats! You made a sale: "Nike Air Force 1 White Men\'s 10"',
      text: "Your item sold!\nItem price: $48.00\nOrder #A1B2C3D4\n",
    });
    expect(p).toEqual({ marketplace: "poshmark", title: "Nike Air Force 1 White Men's 10", priceCents: 4800, orderId: "A1B2C3D4" });
  });

  it("ignores offers, likes and unknown senders", () => {
    expect(parseSaleEmail({ from: "x@poshmark.com", subject: "You received an offer", text: "Offer: $20" })).toBeNull();
    expect(parseSaleEmail({ from: "x@mercari.com", subject: "Someone liked your item", text: "" })).toBeNull();
    expect(parseSaleEmail({ from: "x@random.com", subject: "You made a sale", text: "$10" })).toBeNull();
  });

  it("scores title similarity", () => {
    expect(titleSimilarity("Nike Air Force 1 White Men's 10", "Nike Air Force 1 '07 Low White Men's US 10")).toBeGreaterThan(0.45);
    expect(titleSimilarity("Levi's 501 jeans", "Patagonia fleece jacket")).toBe(0);
  });
});

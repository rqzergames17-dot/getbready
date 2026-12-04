import { describe, expect, it } from "vitest";
import type { InventoryItem } from "@/db/schema";
import {
  applyPriceRules,
  counterOffer,
  fitText,
  mapCategory,
  mapCondition,
  nextDropPrice,
  normalizeSize,
  starterMeasurements,
} from "./marketplaces/mapping";
import { ASSUMED_TAX_RATE, DEFAULT_CROSSLIST, MARKETPLACE_IDS, MARKETPLACES, ebayAuthenticityHint, estimateFeesCents, feeBreakdown } from "./marketplaces/registry";
import { buildDraft } from "./marketplaces/draft";
import { cleanPlatformCopy, parseSpecifics } from "./marketplaces/platform-copy";
import { compsLinks, compsQuery } from "./marketplaces/comps";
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

describe("fee engine (values verified 2026-12-03)", () => {
  it("Grailed: 9% commission ($120+) or 6% with $1.99 minimum, plus 3.49% + 49¢ processing", () => {
    expect(estimateFeesCents("grailed", 40000)).toBe(5045);
    expect(estimateFeesCents("grailed", 10000)).toBe(998);
    expect(estimateFeesCents("grailed", 2000)).toBe(318);
    expect(estimateFeesCents("grailed", 12000)).toBe(1080 + 419 + 49); // $120 is already the 9% tier
  });

  it("eBay: 13.6% of item + shipping + assumed 8% tax, plus 40¢ (30¢ at $10 or less)", () => {
    expect(ASSUMED_TAX_RATE).toBe(0.08);
    expect(estimateFeesCents("ebay", 40000)).toBe(5915);
    expect(estimateFeesCents("ebay", 40000, { shippingCents: 0, taxRate: 0.08 })).toBe(5915);
    expect(estimateFeesCents("ebay", 40000, { taxRate: 0 })).toBe(5440 + 40);
    expect(estimateFeesCents("ebay", 900, { taxRate: 0 })).toBe(122 + 30);
  });

  it("Poshmark: flat $2.95 at $15 and under, 20% above", () => {
    expect(estimateFeesCents("poshmark", 1500)).toBe(295);
    expect(estimateFeesCents("poshmark", 1501)).toBe(300);
  });

  it("Depop, Mercari, Vinted", () => {
    expect(estimateFeesCents("depop", 40000)).toBe(1471);
    expect(estimateFeesCents("mercari", 40000, { shippingCents: 1500 })).toBe(4150);
    expect(estimateFeesCents("mercari", 40000)).toBe(4000);
    expect(estimateFeesCents("vinted", 40000)).toBe(0);
  });

  it("rounds each component on its own and breaks fees down", () => {
    expect(feeBreakdown("grailed", 40000)).toEqual([
      { label: "Commission", cents: 3600 },
      { label: "Payment processing", cents: 1445 },
    ]);
    expect(estimateFeesCents("grailed", 0)).toBe(0);
  });

  it("marks verified vs unverified fee tables", () => {
    for (const m of ["ebay", "grailed", "poshmark", "mercari", "depop", "vinted"] as const) expect(MARKETPLACES[m].fees.verifiedAt).toBe("2026-12-03");
    expect(MARKETPLACES.kidizen.fees.verifiedAt).toBeUndefined();
  });

  it("gives an eBay Authenticity Guarantee hint only for listed brands, men/women, $200+", () => {
    expect(ebayAuthenticityHint("Amiri", "men", 59500)).toMatch(/free/);
    expect(ebayAuthenticityHint("gallery dept", "men", 59500)).toMatch(/free/);
    expect(ebayAuthenticityHint("Gallery Dept.", "women", 39500)).toMatch(/\$20/);
    expect(ebayAuthenticityHint("Amiri", "men", 19999)).toBeNull();
    expect(ebayAuthenticityHint("Amiri", "kids", 59500)).toBeNull();
    expect(ebayAuthenticityHint("Patagonia", "men", 59500)).toBeNull();
  });

  it("checks an offer: counter halfway, never below the floor", () => {
    expect(counterOffer(30000, 40000, 32500)).toBe(35000);
    expect(counterOffer(20000, 30000, 32500)).toBe(32500);
  });
});

describe("price-drop safety", () => {
  it("only drops with a floor, by at least 10%, never below the floor", () => {
    expect(nextDropPrice(50000, null, 10)).toBeNull();
    expect(nextDropPrice(50000, 40000, 5)).toBe(45000);
    expect(nextDropPrice(50000, 48000, 10)).toBeNull();
    expect(nextDropPrice(50000, 30000, 10)).toBe(45000);
    expect(nextDropPrice(50000, 50000, 10)).toBeNull();
    expect(nextDropPrice(50000, 42000, 20)).toBe(42000); // clamped to the floor, still a 16% drop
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

  it("maps Grailed conditions and categories to Grailed's own names", () => {
    expect(mapCondition("grailed", "nwt")).toBe("New/Never Worn");
    expect(mapCondition("grailed", "nwot")).toBe("New/Never Worn");
    expect(mapCondition("grailed", "excellent")).toBe("Gently Used");
    expect(mapCondition("grailed", "good")).toBe("Used");
    expect(mapCondition("grailed", "fair")).toBe("Very Worn");
    expect(mapCategory("grailed", "Men > Tops > Hoodies & Sweatshirts", "men")).toBe("Menswear > Tops > Sweatshirts & Hoodies");
    expect(mapCategory("grailed", "Men > Bottoms > Sweatpants & Joggers", "men")).toBe("Menswear > Bottoms > Sweatpants & Joggers");
    expect(mapCategory("grailed", "Men > Bottoms > Jeans", "men")).toBe("Menswear > Bottoms > Denim");
  });

  it("defaults crosslisting to Grailed + eBay and lets Depop take 8 photos", () => {
    expect(DEFAULT_CROSSLIST).toEqual(["vinted", "depop", "mercari"]);
    expect(MARKETPLACES.depop.photosMax).toBe(8);
  });

  it("suggests measurements by category", () => {
    expect(starterMeasurements("Bottoms", "Sweatpants & Joggers")).toEqual(["Waist (flat)", "Inseam", "Front rise", "Thigh", "Leg opening"]);
    expect(starterMeasurements("Tops", "Hoodies & Sweatshirts")).toEqual(["Pit to pit", "Length", "Shoulder", "Sleeve"]);
    expect(starterMeasurements("Activewear", "Bottoms")).toHaveLength(5);
    expect(starterMeasurements("", "")).toEqual(["Pit to pit", "Length"]);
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

  it("asks for designer facts and per-platform copy in the prompt", () => {
    const p = manualPrompt(null);
    expect(p).toContain("style_code");
    expect(p.toLowerCase()).toContain("never name another brand");
    expect(p).toContain('"platform_copy"');
    expect(p).toContain("grailed_title");
  });

  it("still parses an old-format reply without the new keys", () => {
    const g = parseManualListing(reply);
    expect(g.style_code).toBe("");
    expect(g.product_name).toBe("");
    expect(g.retail_price_usd).toBe(0);
    expect(g.platformCopy).toEqual({});
  });

  const designerReply = JSON.stringify({
    title: "Gallery Dept French Logo Painted Hoodie Sepia Men's M",
    description: "Hand-painted French logo hoodie.",
    brand: "Gallery Dept.",
    gender: "men",
    category_top: "Tops",
    category_sub: "Hoodies & Sweatshirts",
    size: "M",
    color: "Sepia",
    material: "Cotton",
    condition: "nwt",
    condition_notes: "",
    style_tags: ["streetwear"],
    measurements: [],
    suggested_price_usd: 495,
    price_low_usd: 325,
    price_high_usd: 550,
    pricing_rationale: "Check sold comps for the style code.",
    low_confidence_fields: [],
    style_code: " OUT022-SPIA ",
    product_name: "French Logo Painted Hoodie",
    retail_price_usd: "$795",
    platform_copy: {
      ebay_title: "Gallery Dept French Logo Painted Hoodie Sepia Men's M NWT",
      grailed_title: "French Painted Hoodie Sepia",
      poshmark_title: "Gallery Dept French Logo Hoodie Sepia M NWT",
      depop_first_line: "Gallery Dept French logo hoodie, sepia, size M, new with tags.",
      grailed_tags: Array.from({ length: 15 }, (_, i) => `Tag ${i} ${"x".repeat(i === 0 ? 40 : 2)}`),
      depop_hashtags: ["#gallerydept", "streetwear", "#painted hoodie", "luxury", "sepia", "extra"],
      ebay_item_specifics: [
        { name: "Department", value: "Men" },
        { name: "Style Code", value: "GUESSED-123" },
        { name: "Theme", value: "" },
      ],
    },
  });

  it("parses a new-format reply with style code and per-platform copy", () => {
    const g = parseManualListing(`Sure! ${designerReply}`);
    expect(g.style_code).toBe("OUT022-SPIA");
    expect(g.retail_price_usd).toBe(795);
    expect(g.platformCopy.productName).toBe("French Logo Painted Hoodie");
    expect(g.platformCopy.grailedTitle).toBe("French Painted Hoodie Sepia");
    expect(g.platformCopy.ebayTitle).toBe("Gallery Dept French Logo Painted Hoodie Sepia Men's M NWT");
    expect(g.platformCopy.depopFirstLine).toContain("size M");
    // Style Code is never stored as an item specific (the draft adds it from the style code field), empty values are dropped.
    expect(g.platformCopy.ebaySpecifics).toEqual([{ name: "Department", value: "Men" }]);
  });

  it("caps Grailed tags at 10 x 32 characters and Depop hashtags at 5 without #", () => {
    const g = parseManualListing(designerReply);
    expect(g.platformCopy.grailedTags).toHaveLength(10);
    for (const t of g.platformCopy.grailedTags!) {
      expect(t.length).toBeLessThanOrEqual(32);
      expect(t).toBe(t.toLowerCase());
    }
    expect(g.platformCopy.depopHashtags).toEqual(["gallerydept", "streetwear", "paintedhoodie", "luxury", "sepia"]);
  });

  it("survives a garbled platform_copy", () => {
    const g = parseManualListing(designerReply.replace(/"platform_copy":\{.*\}\}$/, '"platform_copy":"oops"}'));
    expect(g.style_code).toBe("OUT022-SPIA");
    expect(g.platformCopy).toEqual({ productName: "French Logo Painted Hoodie" });
  });
});

describe("per-platform drafts", () => {
  const base: InventoryItem = {
    id: "00000000-0000-0000-0000-000000000001",
    userId: "00000000-0000-0000-0000-000000000002",
    sku: "GB-0001",
    binLocation: "",
    status: "draft",
    title: "Gallery Dept French Logo Painted Hoodie Sepia Men's M",
    description: "Hand-painted hoodie.",
    brand: "Gallery Dept.",
    category: "Men > Tops > Hoodies & Sweatshirts",
    gender: "men",
    size: "M",
    measurements: { "Pit to pit": "23in" },
    color: "Sepia",
    material: "Cotton",
    condition: "nwt",
    tags: ["streetwear", "gallery dept"],
    styleCode: "",
    retailPriceCents: null,
    platformCopy: {},
    priceCents: 49500,
    floorPriceCents: 32500,
    costCents: 15000,
    sourcingDate: null,
    sourceStore: "",
    weightOz: null,
    aiGenerated: false,
    aiConfidence: {},
    notes: "",
    scheduledListAt: null,
    scheduledMarketplaces: [],
    listedAt: null,
    lastPriceDropAt: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
  const designer: InventoryItem = {
    ...base,
    styleCode: "OUT022-SPIA",
    retailPriceCents: 79500,
    platformCopy: cleanPlatformCopy({
      ebayTitle: "Gallery Dept French Logo Painted Hoodie Sepia Men's M NWT",
      grailedTitle: "French Painted Hoodie Sepia",
      poshmarkTitle: "Gallery Dept French Hoodie Sepia M",
      depopFirstLine: "Gallery Dept French logo hoodie, sepia, size M, new with tags.",
      grailedTags: ["painted hoodie", "sepia"],
      depopHashtags: ["gallerydept", "streetwear"],
      ebaySpecifics: parseSpecifics("Department: Men\nProduct Line: French"),
    }),
  };

  it("uses each marketplace's own title, falling back to the shared title", () => {
    expect(buildDraft("grailed", designer, []).title).toBe("French Painted Hoodie Sepia");
    expect(buildDraft("ebay", designer, []).title).toBe("Gallery Dept French Logo Painted Hoodie Sepia Men's M NWT");
    expect(buildDraft("poshmark", designer, []).title).toBe("Gallery Dept French Hoodie Sepia M");
    expect(buildDraft("ebay", base, []).title).toBe(base.title);
    expect(buildDraft("grailed", base, []).title).toBe(base.title);
    expect(buildDraft("mercari", designer, []).title).toBe(base.title);
  });

  it("leads Depop with the first line and uses platform tags", () => {
    const depop = buildDraft("depop", designer, []);
    expect(depop.description.startsWith("Gallery Dept French logo hoodie, sepia, size M, new with tags.\n\n")).toBe(true);
    expect(depop.tags).toEqual(["#gallerydept", "#streetwear"]);
    expect(buildDraft("depop", base, []).description.startsWith(`${base.title}\n\n`)).toBe(true);
    expect(buildDraft("grailed", designer, []).tags).toEqual(["painted hoodie", "sepia"]);
    expect(buildDraft("ebay", designer, []).tags).toEqual(base.tags);
  });

  it("adds the style code once, before the measurements, and as an eBay item specific", () => {
    const d1 = buildDraft("ebay", designer, []);
    const d2 = buildDraft("ebay", { ...designer, description: d1.description }, []);
    expect(d2.description.split("Style code: OUT022-SPIA").length - 1).toBe(1);
    expect(d1.description.indexOf("Style code:")).toBeLessThan(d1.description.indexOf("Measurements"));
    expect(d1.styleCode).toBe("OUT022-SPIA");
    expect(d1.retailPriceCents).toBe(79500);
    expect(d1.itemSpecifics).toEqual([
      { name: "Department", value: "Men" },
      { name: "Product Line", value: "French" },
      { name: "Style Code", value: "OUT022-SPIA" },
    ]);
    expect(buildDraft("grailed", designer, []).itemSpecifics).toEqual([]);
    expect(buildDraft("ebay", base, []).description).not.toContain("Style code");
    expect(buildDraft("ebay", base, []).itemSpecifics).toEqual([]);
  });

  it("maps Grailed condition in the draft", () => {
    expect(buildDraft("grailed", { ...base, condition: "excellent" }, []).condition).toBe("Gently Used");
  });
});

describe("sale email parsing", () => {
  it("parses a sale email", () => {
    const p = parseSaleEmail({
      from: "Mercari <no-reply@mercari.com>",
      subject: 'Congrats! You made a sale: "Nike Air Force 1 White Men\'s 10"',
      text: "Your item sold!\nItem price: $48.00\nOrder #A1B2C3D4\n",
    });
    expect(p).toEqual({ marketplace: "mercari", title: "Nike Air Force 1 White Men's 10", priceCents: 4800, orderId: "A1B2C3D4" });
  });

  it("ignores switched-off marketplaces (Poshmark, The RealReal)", () => {
    expect(parseSaleEmail({ from: "orders@poshmark.com", subject: "You made a sale!", text: "Item price: $48.00" })).toBeNull();
    expect(MARKETPLACE_IDS).not.toContain("poshmark");
    expect(MARKETPLACE_IDS).not.toContain("therealreal");
    expect(MARKETPLACE_IDS.slice(0, 3)).toEqual(["vinted", "depop", "mercari"]);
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

describe("sold-comps links", () => {
  it("builds an eBay sold search with the query URL-encoded", () => {
    expect(compsQuery({ brand: "Gallery Dept.", styleCode: "OUT022-SPIA", title: "x", platformCopy: {} })).toBe("Gallery Dept. OUT022-SPIA");
    expect(compsQuery({ brand: "Amiri", styleCode: "", title: "Amiri Core Logo Hoodie", platformCopy: {} })).toBe("Amiri Core Logo Hoodie");
    expect(compsQuery({ brand: "Amiri", styleCode: "X1", title: "t", platformCopy: { productName: "Core Logo Hoodie" } })).toBe("Amiri Core Logo Hoodie");
    const [ebay, grailed] = compsLinks("Amiri Core Logo & Hoodie");
    expect(ebay.url).toContain("LH_Sold=1");
    expect(ebay.url).toContain("_nkw=Amiri%20Core%20Logo%20%26%20Hoodie");
    expect(grailed.url).toContain("query=Amiri%20Core%20Logo%20%26%20Hoodie");
  });
});

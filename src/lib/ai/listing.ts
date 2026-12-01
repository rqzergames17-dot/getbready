import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod/v4";
import { aiThumbnail } from "@/lib/storage";
import { CATEGORY_TREE, CONDITIONS, GENDERS, buildCategory } from "@/lib/marketplaces/mapping";
import type { ListingTemplate } from "@/db/schema";

const MODEL = "claude-opus-5-5";

export const GeneratedListingSchema = z.object({
  title: z.string().describe("SEO title, max 80 characters: Brand + item type + key details + size"),
  description: z.string().describe("Listing description following the template style"),
  brand: z.string().describe("Brand as printed on the label, or empty string if not visible"),
  gender: z.enum(GENDERS),
  category_top: z.enum(Object.keys(CATEGORY_TREE) as [string, ...string[]]),
  category_sub: z.string().describe("One subcategory from the provided list for the chosen top category"),
  size: z.string().describe("Size from the tag, e.g. M, 8, 32x30, US 9. Empty if not visible"),
  color: z.string(),
  material: z.string().describe("Fabric/material from the care label if visible, else best guess"),
  condition: z.enum(CONDITIONS),
  condition_notes: z.string().describe("Any flaws seen (stains, pilling, wear). Empty if none"),
  style_tags: z.array(z.string()).describe("5-10 style/aesthetic keywords buyers search for"),
  measurements: z
    .array(z.object({ name: z.string(), value: z.string() }))
    .describe("Only measurements visible in photos (e.g. a tape measure). Empty array otherwise"),
  suggested_price_usd: z.number(),
  price_low_usd: z.number(),
  price_high_usd: z.number(),
  pricing_rationale: z.string().describe("One or two sentences on why this price"),
  low_confidence_fields: z.array(z.string()).describe("Field names you were unsure about"),
});

export type GeneratedListing = z.infer<typeof GeneratedListingSchema> & { mock: boolean; category: string };

export type TemplateOptions = Pick<ListingTemplate, "tone" | "style" | "footer" | "extraInstructions">;

const DEFAULT_TEMPLATE: TemplateOptions = { tone: "friendly", style: "bullets", footer: "", extraInstructions: "" };

let client: Anthropic | null = null;
function anthropic() {
  client ??= new Anthropic();
  return client;
}

export function aiConfigured() {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

function systemPrompt(t: TemplateOptions) {
  const tree = Object.entries(CATEGORY_TREE)
    .map(([top, subs]) => `- ${top}: ${subs.join(", ")}`)
    .join("\n");
  return `You write resale listings for secondhand clothing, shoes and accessories sold on Poshmark, eBay, Mercari and Depop.

Look closely at every photo: brand labels, size tags, care/fabric labels, flaws, and style. Only state what the photos support. If a tag isn't visible, leave that field empty (or best-guess and list it in low_confidence_fields). Never invent a brand.

Categories (pick category_top and one matching category_sub):
${tree}

Condition: nwt = new with tags attached, nwot = new without tags/never worn, excellent = worn lightly with no visible flaws, good = normal wear, fair = visible flaws.

Pricing: suggest what this realistically SELLS for used on resale marketplaces (sold prices, not asking prices), based on brand, item type, and condition. You have no live sales data, so give an honest range.

Description style: ${t.style === "paragraph" ? "2-3 short paragraphs" : "a one-line hook followed by short bullet points (use '• ')"}. Tone: ${t.tone}. Mention flaws plainly. Do not include measurements you can't see, hashtags, or shipping promises.${t.extraInstructions ? `\n\nSeller's extra instructions: ${t.extraInstructions}` : ""}`;
}

export class NoAiKeyError extends Error {
  constructor() {
    super("No AI key set. Use “Write it with the Claude app” on the item page (free).");
  }
}

// ---------- Free mode: copy a prompt into the Claude app, paste the reply back ----------

const MANUAL_KEYS = `{
  "title": "SEO title, max 80 characters: Brand + item type + key details + size",
  "description": "the listing description",
  "brand": "brand from the label, or \\"\\" if not visible",
  "gender": "women | men | unisex | kids",
  "category_top": "one of the categories above",
  "category_sub": "one subcategory listed for that category",
  "size": "size from the tag, or \\"\\"",
  "color": "",
  "material": "",
  "condition": "nwt | nwot | excellent | good | fair",
  "condition_notes": "flaws you can see, or \\"\\"",
  "style_tags": ["5-10 search keywords"],
  "measurements": [{ "name": "Pit to pit", "value": "20in" }],
  "suggested_price_usd": 0,
  "price_low_usd": 0,
  "price_high_usd": 0,
  "pricing_rationale": "one sentence",
  "low_confidence_fields": ["fields you were unsure about"]
}`;

/** The full prompt the seller pastes into the Claude app along with their photos. */
export function manualPrompt(template?: TemplateOptions | null, hint?: string): string {
  const t = template ?? DEFAULT_TEMPLATE;
  return `${systemPrompt(t)}

I've attached photos of one item.${hint ? ` My notes: ${hint}` : ""}

Reply with ONLY a JSON object (no other text) with exactly these keys:
${MANUAL_KEYS}`;
}

// Lenient version of the schema: Claude-app replies sometimes use "$48" or skip empty fields.
const money = z.preprocess((v) => (typeof v === "string" ? Number(v.replace(/[$,\s]/g, "")) : v), z.number());
const str = z.preprocess((v) => (v == null ? "" : String(v)), z.string());
const ManualSchema = z.object({
  title: str,
  description: str,
  brand: str,
  gender: z.preprocess((v) => String(v ?? "").toLowerCase().trim(), z.enum(GENDERS)).catch("unisex"),
  category_top: z.preprocess(
    (v) => Object.keys(CATEGORY_TREE).find((k) => k.toLowerCase() === String(v ?? "").toLowerCase().trim()) ?? "Other",
    z.string(),
  ),
  category_sub: str,
  size: str,
  color: str,
  material: str,
  condition: z.preprocess((v) => String(v ?? "").toLowerCase().trim(), z.enum(CONDITIONS)).catch("good"),
  condition_notes: str,
  style_tags: z.array(z.string()).catch([]),
  measurements: z.array(z.object({ name: str, value: str })).catch([]),
  suggested_price_usd: money.catch(0),
  price_low_usd: money.catch(0),
  price_high_usd: money.catch(0),
  pricing_rationale: str,
  low_confidence_fields: z.array(z.string()).catch([]),
});

/** Turn whatever the seller pasted from the Claude app into a listing. Throws a plain-English error if it can't. */
export function parseManualListing(pasted: string, template?: TemplateOptions | null): GeneratedListing {
  const start = pasted.indexOf("{");
  const end = pasted.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Couldn't find the listing in what you pasted. Copy Claude's whole reply (it starts with { ).");
  let json: unknown;
  try {
    json = JSON.parse(pasted.slice(start, end + 1));
  } catch {
    throw new Error("What you pasted got cut off or changed. Copy Claude's whole reply again, using its copy button.");
  }
  const r = ManualSchema.safeParse(json);
  if (!r.success) throw new Error("Claude's reply was missing pieces. Ask it to \"reply with the full JSON again\" and paste that.");
  if (!r.data.title.trim() && !r.data.description.trim()) throw new Error("The reply had no title or description. Try again.");
  return finalize(r.data, template ?? DEFAULT_TEMPLATE, false);
}

/** Generate a listing from photo storage keys (first 8 are sent). */
export async function generateListing(photoKeys: string[], template?: TemplateOptions | null, hint?: string): Promise<GeneratedListing> {
  const t = template ?? DEFAULT_TEMPLATE;
  if (!aiConfigured()) {
    // AI_DEMO=1 keeps the old sample listings for demos; otherwise never invent data.
    if (process.env.AI_DEMO === "1") return finalize(mockListing(photoKeys.length, hint), t, true);
    throw new NoAiKeyError();
  }

  const images = await Promise.all(
    photoKeys.slice(0, 8).map(async (k) => ({
      type: "image" as const,
      source: { type: "base64" as const, media_type: "image/jpeg" as const, data: (await aiThumbnail(k)).toString("base64") },
    })),
  );

  const response = await anthropic().beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(GeneratedListingSchema) },
    system: systemPrompt(t),
    messages: [
      {
        role: "user",
        content: [
          ...images,
          { type: "text", text: `Create the listing for this item.${hint ? ` Seller notes: ${hint}` : ""}` },
        ],
      },
    ],
  });

  if (response.stop_reason === "refusal") throw new Error("The AI declined to describe these photos. Fill the listing in manually.");
  if (response.stop_reason === "max_tokens") throw new Error("The AI response was cut off. Try again.");
  if (!response.parsed_output) throw new Error("The AI returned an unreadable listing. Try again.");
  return finalize(response.parsed_output, t, false);
}

function finalize(g: z.infer<typeof GeneratedListingSchema>, t: TemplateOptions, mock: boolean): GeneratedListing {
  const subs = CATEGORY_TREE[g.category_top] ?? [];
  const sub = subs.find((s) => s.toLowerCase() === g.category_sub.toLowerCase()) ?? subs[0] ?? "";
  const genderLabel = g.gender[0].toUpperCase() + g.gender.slice(1);
  let description = g.description.trim();
  if (g.condition_notes && !description.toLowerCase().includes(g.condition_notes.toLowerCase().slice(0, 20))) {
    description += `\n\nCondition notes: ${g.condition_notes}`;
  }
  if (t.footer) description += `\n\n${t.footer}`;
  return {
    ...g,
    title: g.title.slice(0, 80),
    description,
    category_sub: sub,
    category: buildCategory(genderLabel, g.category_top, sub),
    mock,
  };
}

/** Realistic stand-in so the full flow works before an API key is added. */
function mockListing(photoCount: number, hint?: string): z.infer<typeof GeneratedListingSchema> {
  const samples = [
    {
      title: "Patagonia Better Sweater Fleece Jacket Full Zip Navy Women's M",
      brand: "Patagonia",
      gender: "women" as const,
      category_top: "Outerwear",
      category_sub: "Jackets",
      size: "M",
      color: "Navy",
      material: "100% Polyester fleece",
      condition: "excellent" as const,
      style_tags: ["gorpcore", "outdoor", "fleece", "cozy", "layering", "classic"],
      price: 55,
    },
    {
      title: "Levi's 501 Original Fit Jeans Medium Wash Men's 32x30 Button Fly",
      brand: "Levi's",
      gender: "men" as const,
      category_top: "Bottoms",
      category_sub: "Jeans",
      size: "32x30",
      color: "Blue",
      material: "100% Cotton denim",
      condition: "good" as const,
      style_tags: ["vintage", "denim", "straight leg", "workwear", "classic", "90s"],
      price: 32,
    },
    {
      title: "Nike Air Force 1 '07 Low White Sneakers Men's US 10",
      brand: "Nike",
      gender: "men" as const,
      category_top: "Shoes",
      category_sub: "Sneakers",
      size: "10",
      color: "White",
      material: "Leather",
      condition: "good" as const,
      style_tags: ["sneakers", "streetwear", "af1", "everyday", "classic", "white sneakers"],
      price: 48,
    },
  ];
  const s = samples[(photoCount + (hint?.length ?? 0)) % samples.length];
  return {
    title: s.title,
    description: `[DEMO: add ANTHROPIC_API_KEY for real AI listings]\n${s.brand} ${s.category_sub.toLowerCase()} in ${s.color.toLowerCase()}.\n\n• Size ${s.size}\n• ${s.material}\n• Smoke-free home`,
    brand: s.brand,
    gender: s.gender,
    category_top: s.category_top,
    category_sub: s.category_sub,
    size: s.size,
    color: s.color,
    material: s.material,
    condition: s.condition,
    condition_notes: "",
    style_tags: s.style_tags,
    measurements: [],
    suggested_price_usd: s.price,
    price_low_usd: Math.round(s.price * 0.8),
    price_high_usd: Math.round(s.price * 1.25),
    pricing_rationale: "Demo estimate. Real AI pricing needs an API key.",
    low_confidence_fields: ["size"],
  };
}

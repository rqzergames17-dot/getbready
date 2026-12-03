import type { PlatformCopy } from "@/db/schema";
import { fitText } from "./mapping";

const line = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Trim, de-duplicate and cap per-platform copy, dropping empty values.
 * Titles: eBay/Poshmark 80, Grailed 60, Depop first line 100 characters.
 * Grailed tags: 10 x 32 characters, lowercase. Depop hashtags: 5, no "#".
 * "Style Code" is never stored as an item specific: the draft adds it from the
 * item's style code field, so an empty style code can't sneak back in here.
 */
export function cleanPlatformCopy(c: PlatformCopy): PlatformCopy {
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];
  const out: PlatformCopy = {};
  const productName = line(c.productName ?? "");
  const ebayTitle = fitText(line(c.ebayTitle ?? ""), 80);
  const grailedTitle = fitText(line(c.grailedTitle ?? ""), 60);
  const poshmarkTitle = fitText(line(c.poshmarkTitle ?? ""), 80);
  const depopFirstLine = fitText(line(c.depopFirstLine ?? ""), 100);
  if (productName) out.productName = productName;
  if (ebayTitle) out.ebayTitle = ebayTitle;
  if (grailedTitle) out.grailedTitle = grailedTitle;
  if (poshmarkTitle) out.poshmarkTitle = poshmarkTitle;
  if (depopFirstLine) out.depopFirstLine = depopFirstLine;
  const tags = uniq((c.grailedTags ?? []).map((t) => line(t).toLowerCase().slice(0, 32).trim())).slice(0, 10);
  if (tags.length) out.grailedTags = tags;
  const hashtags = uniq((c.depopHashtags ?? []).map((t) => t.replace(/#/g, "").replace(/\s+/g, "").toLowerCase().slice(0, 32))).slice(0, 5);
  if (hashtags.length) out.depopHashtags = hashtags;
  const seen = new Set<string>();
  const specifics = (c.ebaySpecifics ?? [])
    .map((s) => ({ name: line(s.name), value: line(s.value) }))
    .filter((s) => s.name && s.value && !/^style\s*code$/i.test(s.name))
    .filter((s) => !seen.has(s.name.toLowerCase()) && seen.add(s.name.toLowerCase()))
    .slice(0, 20);
  if (specifics.length) out.ebaySpecifics = specifics;
  return out;
}

/** "Name: value" lines (from the item form) to item specifics. */
export function parseSpecifics(text: string): { name: string; value: string }[] {
  return text
    .split(/\r?\n/)
    .map((l) => {
      const i = l.indexOf(":");
      return i > 0 ? { name: l.slice(0, i).trim(), value: l.slice(i + 1).trim() } : null;
    })
    .filter((s): s is { name: string; value: string } => !!s && !!s.name && !!s.value);
}

/** Comma- (or space-, for hashtags) separated list from a text input. */
export function splitList(text: string, bySpace = false): string[] {
  return text
    .split(bySpace ? /[,\s]+/ : /,/)
    .map((t) => t.trim())
    .filter(Boolean);
}

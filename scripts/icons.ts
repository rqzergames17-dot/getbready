// Generates the PWA / extension icons from one SVG. Run: npx tsx scripts/icons.ts
import sharp from "sharp";
import fs from "node:fs/promises";

const svg = (pad: number, round: number) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${round}" fill="#d98722"/>
  <g transform="translate(${pad} ${pad}) scale(${(512 - pad * 2) / 512})">
    <text x="256" y="360" text-anchor="middle" font-family="Arial Black, Arial, Helvetica, sans-serif" font-weight="900" font-size="330" fill="#ffffff">B</text>
    <rect x="150" y="400" width="212" height="22" rx="11" fill="#fdf7ec" opacity="0.9"/>
  </g>
</svg>`;

const out = [
  ["public/icons/icon-192.png", 192, svg(40, 96)],
  ["public/icons/icon-512.png", 512, svg(40, 96)],
  ["public/icons/icon-maskable-512.png", 512, svg(110, 0)],
  ["public/icons/apple-touch-icon.png", 180, svg(40, 0)],
  ["public/icons/badge-96.png", 96, svg(20, 48)],
  ["extension/icons/icon-16.png", 16, svg(20, 96)],
  ["extension/icons/icon-48.png", 48, svg(30, 96)],
  ["extension/icons/icon-128.png", 128, svg(40, 96)],
] as const;

for (const [file, size, s] of out) {
  await fs.mkdir(file.split("/").slice(0, -1).join("/"), { recursive: true });
  await sharp(Buffer.from(s)).resize(size, size).png().toFile(file);
  console.log("wrote", file);
}

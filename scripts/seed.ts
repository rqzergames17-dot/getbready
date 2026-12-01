// Demo data so every screen has something in it. Run: npm run db:seed
// Creates demo@getbready.app / demo1234 if no user exists, otherwise adds to the first user.
import "dotenv/config";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { db, pool, schema } from "../src/db";
import { hashPassword } from "../src/lib/auth-hash";
import { saveImage } from "../src/lib/storage";
import { ensureConnections } from "../src/lib/services/connections";
import { seedDefaults } from "../src/lib/services/defaults";
import { crosslist } from "../src/lib/services/crosslist";
import { recordSale } from "../src/lib/services/sales";

const ITEMS = [
  { title: "Patagonia Better Sweater Fleece Jacket Navy Women's M", brand: "Patagonia", category: "Women > Outerwear > Jackets", gender: "women", size: "M", color: "Navy", condition: "excellent", price: 5500, cost: 800, hue: "#1e3a5f" },
  { title: "Levi's 501 Original Fit Jeans Medium Wash Men's 32x30", brand: "Levi's", category: "Men > Bottoms > Jeans", gender: "men", size: "32x30", color: "Blue", condition: "good", price: 3200, cost: 400, hue: "#4a6fa5" },
  { title: "Nike Air Force 1 '07 Low White Men's US 10", brand: "Nike", category: "Men > Shoes > Sneakers", gender: "men", size: "10", color: "White", condition: "good", price: 4800, cost: 1200, hue: "#e8e8e8" },
  { title: "Free People Floral Maxi Dress Boho Women's S", brand: "Free People", category: "Women > Dresses > Maxi", gender: "women", size: "S", color: "Multicolor", condition: "nwt", price: 6800, cost: 600, hue: "#c97b84" },
  { title: "Vintage 90s Carhartt Detroit Jacket Brown Men's L", brand: "Carhartt", category: "Men > Outerwear > Jackets", gender: "men", size: "L", color: "Brown", condition: "good", price: 12500, cost: 1500, hue: "#7a5230" },
  { title: "Lululemon Align High-Rise Pant 25\" Black Women's 6", brand: "Lululemon", category: "Women > Activewear > Bottoms", gender: "women", size: "6", color: "Black", condition: "excellent", price: 5200, cost: 700, hue: "#1a1a1a" },
];

async function photo(hue: string, label: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200"><rect width="1200" height="1200" fill="#f4f2ee"/><rect x="250" y="200" width="700" height="800" rx="60" fill="${hue}"/><text x="600" y="1120" text-anchor="middle" font-family="Arial" font-size="54" fill="#555">${label.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</text></svg>`;
  return sharp(Buffer.from(svg)).jpeg().toBuffer();
}

async function main() {
  let [user] = await db.select().from(schema.users).limit(1);
  if (!user) {
    [user] = await db
      .insert(schema.users)
      .values({ email: "demo@getbready.app", name: "Demo", passwordHash: await hashPassword("demo1234"), settings: { notifyPush: true, skuPrefix: "GB", nextSkuNumber: 1, mileageRateCents: 70 } })
      .returning();
    await ensureConnections(user.id);
    await seedDefaults(user.id);
    console.log("Created demo@getbready.app / demo1234");
  }
  await ensureConnections(user.id);
  const created: string[] = [];
  let n = user.settings.nextSkuNumber ?? 1;
  for (const it of ITEMS) {
    const [item] = await db
      .insert(schema.inventoryItems)
      .values({
        userId: user.id,
        sku: `GB-${String(n++).padStart(4, "0")}`,
        title: it.title,
        description: `${it.brand} in great shape.\n\n• Size ${it.size}\n• Color: ${it.color}\n• Smoke-free home`,
        brand: it.brand,
        category: it.category,
        gender: it.gender,
        size: it.size,
        color: it.color,
        condition: it.condition,
        tags: ["demo"],
        priceCents: it.price,
        floorPriceCents: Math.round(it.price * 0.7),
        costCents: it.cost,
        sourceStore: "Goodwill",
        sourcingDate: new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10),
        binLocation: `A${created.length + 1}`,
      })
      .returning();
    const img = await saveImage(user.id, await photo(it.hue, it.brand));
    await db.insert(schema.itemPhotos).values({ itemId: item.id, path: img.key, width: img.width, height: img.height, position: 0 });
    created.push(item.id);
  }
  await db.update(schema.users).set({ settings: { ...user.settings, nextSkuNumber: n } }).where(eq(schema.users.id, user.id));

  // Put everything into demo mode for the seed so nothing touches real accounts.
  await db.update(schema.marketplaceConnections).set({ mode: "mock", status: "connected" }).where(eq(schema.marketplaceConnections.userId, user.id));
  await crosslist(user.id, created.slice(0, 5), ["ebay", "poshmark", "mercari", "depop"]);
  await recordSale({ userId: user.id, itemId: created[0], marketplace: "poshmark", grossCents: 5500, shippingLabelCents: 0, orderId: "seed-1", source: "mock", soldAt: new Date(Date.now() - 2 * 86_400_000) });
  await recordSale({ userId: user.id, itemId: created[1], marketplace: "ebay", grossCents: 3400, shippingLabelCents: 650, orderId: "seed-2", source: "mock" });
  await db.insert(schema.expenses).values([
    { userId: user.id, date: new Date().toISOString().slice(0, 10), category: "shipping_supplies", description: "Poly mailers (100)", amountCents: 1899 },
    { userId: user.id, date: new Date().toISOString().slice(0, 10), category: "mileage", description: "Thrift run", amountCents: 1400, miles: "20" },
  ]);
  console.log(`Seeded ${created.length} items, 2 sales, 2 expenses. All marketplaces set to demo mode.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());

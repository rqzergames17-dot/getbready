import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  numeric,
  date,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// All money is stored as integer cents to avoid floating point errors.

export const ITEM_STATUSES = ["draft", "active", "crosslisted", "sold", "needs_review"] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const LISTING_STATUSES = ["pending", "active", "sold", "delisted", "error", "needs_action"] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull().default(""),
  passwordHash: text("password_hash").notNull(),
  settings: jsonb("settings").$type<UserSettings>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type UserSettings = {
  defaultTemplateId?: string;
  notifyPush?: boolean;
  notifyEmail?: boolean;
  skuPrefix?: string;
  nextSkuNumber?: number;
  mileageRateCents?: number; // IRS standard mileage rate in cents per mile
};

export const marketplaceConnections = pgTable(
  "marketplace_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    marketplace: text("marketplace").notNull(),
    // api: official API, extension: browser extension fills forms, assisted: copy/paste helper, mock: simulated
    mode: text("mode").notNull().default("mock"),
    status: text("status").notNull().default("disconnected"),
    username: text("username"),
    // Encrypted JSON (OAuth tokens etc). Never sent to the browser.
    credentialsEnc: text("credentials_enc"),
    settings: jsonb("settings").$type<ConnectionSettings>().notNull().default({}),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("conn_user_market_idx").on(t.userId, t.marketplace)],
);

export type ConnectionSettings = {
  markupPercent?: number; // e.g. 10 = +10% over base price
  markupFlatCents?: number;
  rounding?: "none" | "whole" | "99" | "5";
  shippingPreset?: string; // marketplace-specific shipping option id
  autoDelist?: boolean;
};

export type PlatformCopy = {
  productName?: string;
  ebayTitle?: string;
  grailedTitle?: string;
  poshmarkTitle?: string;
  depopFirstLine?: string;
  grailedTags?: string[];
  depopHashtags?: string[];
  ebaySpecifics?: { name: string; value: string }[];
};

export const listingTemplates = pgTable("listing_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  tone: text("tone").notNull().default("friendly"),
  style: text("style").notNull().default("bullets"), // bullets | paragraph
  footer: text("footer").notNull().default(""),
  extraInstructions: text("extra_instructions").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const inventoryItems = pgTable(
  "inventory_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    sku: text("sku").notNull(),
    binLocation: text("bin_location").notNull().default(""),
    status: text("status").$type<ItemStatus>().notNull().default("draft"),
    title: text("title").notNull().default(""),
    description: text("description").notNull().default(""),
    brand: text("brand").notNull().default(""),
    category: text("category").notNull().default(""), // canonical category path, e.g. "Women > Tops > Blouses"
    gender: text("gender").notNull().default(""), // women | men | unisex | kids
    size: text("size").notNull().default(""),
    measurements: jsonb("measurements").$type<Record<string, string>>().notNull().default({}),
    color: text("color").notNull().default(""),
    material: text("material").notNull().default(""),
    condition: text("condition").notNull().default(""), // nwt | nwot | excellent | good | fair
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    // Designer facts copied from the tags (empty / null when not printed on a tag; never guessed).
    styleCode: text("style_code").notNull().default(""),
    retailPriceCents: integer("retail_price_cents"),
    // Per-marketplace titles, tags and item specifics (empty = use the shared title/tags).
    platformCopy: jsonb("platform_copy").$type<PlatformCopy>().notNull().default({}),
    priceCents: integer("price_cents"),
    floorPriceCents: integer("floor_price_cents"),
    costCents: integer("cost_cents").notNull().default(0),
    sourcingDate: date("sourcing_date"),
    sourceStore: text("source_store").notNull().default(""),
    weightOz: integer("weight_oz"),
    aiGenerated: boolean("ai_generated").notNull().default(false),
    aiConfidence: jsonb("ai_confidence").$type<Record<string, number>>().notNull().default({}),
    notes: text("notes").notNull().default(""),
    scheduledListAt: timestamp("scheduled_list_at", { withTimezone: true }),
    scheduledMarketplaces: jsonb("scheduled_marketplaces").$type<string[]>().notNull().default([]),
    listedAt: timestamp("listed_at", { withTimezone: true }),
    lastPriceDropAt: timestamp("last_price_drop_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("items_user_status_idx").on(t.userId, t.status), uniqueIndex("items_user_sku_idx").on(t.userId, t.sku)],
);

export const itemPhotos = pgTable(
  "item_photos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemId: uuid("item_id").notNull().references(() => inventoryItems.id, { onDelete: "cascade" }),
    path: text("path").notNull(), // storage key
    cleanedPath: text("cleaned_path"), // background-removed version, if any
    position: integer("position").notNull().default(0),
    width: integer("width"),
    height: integer("height"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("photos_item_idx").on(t.itemId)],
);

export const platformListings = pgTable(
  "platform_listings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").notNull().references(() => inventoryItems.id, { onDelete: "cascade" }),
    marketplace: text("marketplace").notNull(),
    status: text("status").$type<ListingStatus>().notNull().default("pending"),
    externalId: text("external_id"),
    url: text("url"),
    priceCents: integer("price_cents"),
    likes: integer("likes").notNull().default(0),
    errors: jsonb("errors").$type<string[]>().notNull().default([]),
    listedAt: timestamp("listed_at", { withTimezone: true }),
    lastRelistAt: timestamp("last_relist_at", { withTimezone: true }),
    delistedAt: timestamp("delisted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("listing_item_market_idx").on(t.itemId, t.marketplace),
    index("listing_user_status_idx").on(t.userId, t.status),
  ],
);

export const sales = pgTable(
  "sales",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").references(() => inventoryItems.id, { onDelete: "set null" }),
    marketplace: text("marketplace").notNull(),
    saleDate: timestamp("sale_date", { withTimezone: true }).notNull().defaultNow(),
    grossCents: integer("gross_cents").notNull(),
    platformFeeCents: integer("platform_fee_cents").notNull().default(0),
    shippingLabelCents: integer("shipping_label_cents").notNull().default(0),
    otherFeesCents: integer("other_fees_cents").notNull().default(0),
    costCents: integer("cost_cents").notNull().default(0), // COGS snapshot at time of sale
    orderId: text("order_id"),
    buyer: text("buyer"),
    shipStatus: text("ship_status").notNull().default("pending"), // pending | shipped | delivered
    source: text("source").notNull().default("manual"), // manual | email | api | mock
    needsReview: boolean("needs_review").notNull().default(false),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sales_user_date_idx").on(t.userId, t.saleDate)],
);

export const EXPENSE_CATEGORIES = [
  "shipping_supplies",
  "mileage",
  "subscriptions",
  "inventory_sourcing_fees",
  "equipment",
  "advertising",
  "other",
] as const;

export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    category: text("category").notNull(),
    description: text("description").notNull().default(""),
    amountCents: integer("amount_cents").notNull().default(0),
    miles: numeric("miles", { precision: 10, scale: 1 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("expenses_user_date_idx").on(t.userId, t.date)],
);

export const AUTOMATION_TYPES = ["relist_stale", "price_drop", "scheduled_drop", "share_closet", "offer_to_likers"] as const;
export type AutomationType = (typeof AUTOMATION_TYPES)[number];

export const automationRules = pgTable("automation_rules", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: text("type").$type<AutomationType>().notNull(),
  name: text("name").notNull(),
  enabled: boolean("enabled").notNull().default(false),
  marketplaces: jsonb("marketplaces").$type<string[]>().notNull().default([]),
  config: jsonb("config").$type<AutomationConfig>().notNull().default({}),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type AutomationConfig = {
  minDaysListed?: number;
  maxLikes?: number;
  dropPercent?: number;
  offerPercent?: number;
  intervalHours?: number;
};

// Work the browser extension picks up (list/delist on sites without an API).
// The phone can queue these; the desktop extension executes them later.
export const extensionTasks = pgTable(
  "extension_tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").notNull().references(() => inventoryItems.id, { onDelete: "cascade" }),
    marketplace: text("marketplace").notNull(),
    action: text("action").notNull(), // list | delist | relist
    status: text("status").notNull().default("queued"), // queued | opened | done | failed | cancelled
    externalUrl: text("external_url"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ext_tasks_user_status_idx").on(t.userId, t.status)],
);

export const activityLog = pgTable(
  "activity_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").references(() => inventoryItems.id, { onDelete: "set null" }),
    ruleId: uuid("rule_id").references(() => automationRules.id, { onDelete: "set null" }),
    marketplace: text("marketplace"),
    level: text("level").notNull().default("info"), // info | warn | error
    message: text("message").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("activity_user_created_idx").on(t.userId, t.createdAt)],
);

export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  url: text("url"),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const pushSubscriptions = pgTable("push_subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Sale notification emails already processed, so we never double-count a sale.
export const emailEvents = pgTable("email_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  messageId: text("message_id").notNull().unique(),
  fromAddress: text("from_address").notNull().default(""),
  subject: text("subject").notNull().default(""),
  marketplace: text("marketplace"),
  parsed: jsonb("parsed").$type<Record<string, unknown>>(),
  saleId: uuid("sale_id").references(() => sales.id, { onDelete: "set null" }),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

// Token the browser extension uses to talk to the app.
export const apiTokens = pgTable("api_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;
export type InventoryItem = typeof inventoryItems.$inferSelect;
export type NewInventoryItem = typeof inventoryItems.$inferInsert;
export type ItemPhoto = typeof itemPhotos.$inferSelect;
export type PlatformListing = typeof platformListings.$inferSelect;
export type Sale = typeof sales.$inferSelect;
export type Expense = typeof expenses.$inferSelect;
export type AutomationRule = typeof automationRules.$inferSelect;
export type MarketplaceConnection = typeof marketplaceConnections.$inferSelect;
export type ListingTemplate = typeof listingTemplates.$inferSelect;
export type ExtensionTask = typeof extensionTasks.$inferSelect;

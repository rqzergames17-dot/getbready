# GetBready

A reselling app that runs in your phone's browser (installable to your home screen) and on desktop. It covers:

- **Snap & list:** take photos, and AI fills in brand, size, category, condition, title, description and a price range.
- **Crosslist with one tap:** send an item to eBay, Poshmark, Mercari, Depop and 10 other marketplaces, with per-marketplace markups.
- **Auto-delist:** when an item sells anywhere, it's taken down everywhere else and you get a push alert.
- **Inventory, sales, expenses and profit:** every item's cost, fees, shipping, net profit and ROI, with CSV exports and a tax summary.
- **Cloud automations:** relisting stale items, price drops and scheduled drops run every 15 minutes, even with your phone off.

---

## What's real and what's demo

Read this first, so nothing surprises you.

| Piece | Status |
|---|---|
| AI listings (Claude vision) | **Free mode by default:** each item gets "Write it with the Claude app". You copy a prompt, attach the photos in your Claude app, and paste the reply back, which fills every field. Costs nothing beyond your Claude plan. Set `ANTHROPIC_API_KEY` for one-tap automatic listings (paid per listing). `AI_DEMO=1` shows fake sample listings, for demos only. |
| eBay | **Real API** (Inventory, Account, Fulfillment) once you add eBay developer keys and connect your account. Otherwise demo. Written to eBay's docs but **not yet tested against a live eBay account**. |
| Shopify | **Real API** (Admin GraphQL) once you add a store token. Otherwise demo. Also untested against a live store. |
| Poshmark, Mercari, Depop | **Browser extension.** It fills the listing form in your own logged-in Chrome, and you click List. These marketplaces have no public API. Tested against a stand-in form page, **not yet on the live sites**, so expect to tune it the first time you use it (see below). |
| Vinted, Grailed, Kidizen, Curtsy, Vestiaire, Whatnot, Facebook, Instagram | **Assisted:** a copy-and-paste helper that works well on a phone. Each can also be switched to demo mode. |
| The RealReal | Consignment only: record payouts as sales. |
| Sale detection on no-API marketplaces | **Real:** the worker reads "you made a sale" emails over IMAP. Email formats aren't published, so anything it can't match confidently is flagged for review instead of guessed. |
| Closet sharing and offers to likers | **Demo only, on purpose.** Automating these on Poshmark, Mercari or Depop breaks their rules and is how accounts get banned. |
| Platform fee numbers | **Estimates** that pre-fill each sale and drive the "What you'd get" preview on each item. eBay, Grailed, Poshmark, Mercari, Depop and Vinted were checked on 2026-12-03 (eBay and Depop fees include an assumed 8% sales tax); the rest are marked unverified. Fees change, so edit them to match the real payout. |

---

## Run it on your computer

Requirements: Node 22.12+ and PostgreSQL 13+ (or Docker).

```bash
npm install
cp .env.example .env          # then edit DATABASE_URL
npm run setup                 # prints SESSION_SECRET + push keys: paste them into .env
npm run db:push               # creates the tables (run it again after every update)
npm run db:seed               # optional: demo data, login demo@getbready.app / demo1234
npm run dev                   # http://localhost:3000
npm run worker                # in a second terminal: automations + sale detection
```

With no seed, the first visit asks you to create the owner account. Sign-up closes after that.

If you don't have Postgres:

```bash
docker run -d --name getbready-db -e POSTGRES_PASSWORD=bready -e POSTGRES_USER=bready -e POSTGRES_DB=getbready -p 5432:5432 postgres:16
```

## Deploy (Railway, about 15 minutes)

Phone camera uploads, "Add to Home Screen", push alerts and eBay all need a public **https** URL, so deploy before you use it for real.

1. Push this repo to GitHub (done if you're reading it there).
2. On railway.com: **New Project → Deploy from GitHub repo** → pick `getbready`.
3. **+ New → Database → PostgreSQL.** Copy its `DATABASE_URL` into the web service's Variables.
4. In the web service's **Variables**, add everything from `.env.example` that you're using, at minimum `DATABASE_URL`, `SESSION_SECRET`, `APP_URL` (your Railway https URL), `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, plus `ANTHROPIC_API_KEY` for real AI.
5. **Settings → Volumes:** add a volume mounted at `/app/uploads` and set `UPLOAD_DIR=/app/uploads`. Without it, photos disappear on every deploy.
6. **Settings → Networking:** generate a domain, and put it in `APP_URL`.
7. Add a **second service from the same repo** for the worker. Set its start command to `npm run worker` and give it the same variables (use Railway's "shared variables").

`railway.json` already sets the build, runs the schema push before each deploy, and starts the web app.

## Put it on your phone

1. Open your deployed URL on your phone.
2. **iPhone:** in Safari, tap Share → **Add to Home Screen**. **Android:** in Chrome, tap ⋮ → **Install app**.
3. Open GetBready from the home screen, go to **Settings → Turn on sale alerts on this device**. (On iPhone, push only works from the home-screen app, iOS 16.4 or later.)

## Browser extension (Poshmark, Mercari, Depop)

1. On your computer, open Chrome and go to `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick this repo's `extension/` folder.
2. In GetBready, go to **Settings → Browser extension → Create pairing token**.
3. Click the GetBready extension icon, open **Pairing**, paste your App URL and the token, and click **Save & test**. Chrome asks permission to reach your app's domain: allow it.
4. Crosslist an item to Poshmark/Mercari/Depop (from your phone or desktop). The job appears in the extension. Click **Open next job**, then **Fill the form**, pick category/size/condition from the hints, and click the marketplace's own List button. Then click **Done, I listed it**.

It never clicks List for you. It finds fields by their visible labels, so small site redesigns usually don't break it. When something isn't found, the panel keeps a Copy button for it. If a field stops filling after a redesign, update the keywords in `SITES` at the top of `extension/content.js`.

## Optional integrations

- **eBay:** create an app at developer.ebay.com. Set `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET`, `EBAY_RU_NAME`, and `EBAY_ENV=production` (or `sandbox` to test). In the RuName settings, set the "auth accepted URL" to `https://YOUR_APP/api/ebay/callback`. On your eBay seller account, create shipping, payment and return business policies and a ship-from location. Then go to **Settings → eBay → mode: Official API → Connect eBay account**.
- **Shopify:** in the Shopify admin, go to Settings → Apps → Develop apps, create an app with `write_products` and `read_orders` scopes, and set `SHOPIFY_STORE_DOMAIN` (`yourstore.myshopify.com`) and `SHOPIFY_ADMIN_TOKEN`.
- **Sale emails (Gmail):** turn on 2-step verification, create an App Password, and set `IMAP_USER` / `IMAP_PASSWORD`. The worker checks every 5 minutes.
- **Email alerts:** set the `SMTP_*` variables and tick "Email alerts" in Settings.
- **Background removal:** set `REMOVE_BG_API_KEY` (remove.bg). This adds a "Clean background" button on each photo.

## How it's built

- **Stack:** Next.js 16 (App Router, server actions), PostgreSQL with Drizzle ORM, and pg-boss for background jobs (runs on the same Postgres, so there's no Redis).
- **AI:** `src/lib/ai/listing.ts` uses Claude vision with a structured-output schema, so the listing always comes back as valid fields.
- **Marketplaces:** `src/lib/marketplaces/`
  - `registry.ts`: per-marketplace facts (modes, limits, fee estimates).
  - `mapping.ts`: category, size and condition mapping, plus pricing rules.
  - `adapters/`: eBay, Shopify, and the demo adapter. To add a real API later, write an adapter and register it in `index.ts`.
- **Workflow:** `src/lib/services/`
  - `crosslist.ts`: listing, delisting and validation.
  - `sales.ts`: recording sales and auto-delist.
  - `automation.ts`: relist, price drop and scheduled drops.
  - `sale-emails.ts`: email parsing and matching.
- **Tables** (`src/db/schema.ts`): users, marketplace_connections, inventory_items, item_photos, platform_listings, sales, expenses, automation_rules, extension_tasks, plus notifications, push and activity log tables.
- **PWA:** `public/manifest.webmanifest`, and `public/sw.js` for the offline page and push.

```bash
npm test          # unit tests (pricing, mapping, fees, CSV, email parsing)
npm run typecheck
```

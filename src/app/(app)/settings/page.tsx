import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { aiConfigured } from "@/lib/ai/listing";
import { ensureConnections } from "@/lib/services/connections";
import { apiConfigured, isMarketplaceId, marketplaceRank, MARKETPLACES, MODE_LABELS, type ConnectionMode } from "@/lib/marketplaces/registry";
import { PageHeader } from "@/components/ui";
import { logout } from "../../login/actions";
import { disconnectAction, saveTemplateAction, deleteTemplateAction, updateConnectionAction, updateProfileAction } from "../actions";
import { ExtensionPairing, PushToggle } from "./client";

function Check({ ok, label, hint }: { ok: boolean; label: string; hint: string }) {
  return (
    <li className="flex items-start gap-2 text-sm">
      <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${ok ? "bg-emerald-500" : "bg-stone-400"}`} />
      <span>
        <b>{label}</b> <span className="muted">{ok ? "ready" : hint}</span>
      </span>
    </li>
  );
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ ebay?: string }> }) {
  const user = await requireUser();
  const ebayStatus = (await searchParams).ebay;
  const [conns, templates, tokens] = await Promise.all([
    ensureConnections(user.id),
    db.select().from(schema.listingTemplates).where(eq(schema.listingTemplates.userId, user.id)),
    db.select().from(schema.apiTokens).where(eq(schema.apiTokens.userId, user.id)),
  ]);
  const s = user.settings;
  const groups = [
    { id: "core", label: "Core marketplaces" },
    { id: "luxury_social", label: "Luxury, consignment & social" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Settings" />

      <section className="card p-4">
        <h2 className="mb-2 font-bold">Setup status</h2>
        <ul className="flex flex-col gap-1.5">
          <Check ok={aiConfigured()} label="Automatic AI listings" hint="free mode (copy/paste with your Claude app). Set ANTHROPIC_API_KEY for one-tap listings" />
          <Check ok={apiConfigured("ebay")} label="eBay API" hint="demo mode: set EBAY_CLIENT_ID / SECRET / RU_NAME" />
          <Check ok={apiConfigured("shopify")} label="Shopify API" hint="demo mode: set SHOPIFY_STORE_DOMAIN / ADMIN_TOKEN" />
          <Check ok={Boolean(process.env.IMAP_USER && process.env.IMAP_PASSWORD)} label="Sale detection from email" hint="set IMAP_USER / IMAP_PASSWORD (Gmail app password)" />
          <Check ok={Boolean(process.env.VAPID_PUBLIC_KEY)} label="Phone push alerts" hint="run npm run setup to generate VAPID keys" />
          <Check ok={Boolean(process.env.SMTP_HOST)} label="Email alerts" hint="optional: set SMTP_*" />
          <Check ok={Boolean(process.env.REMOVE_BG_API_KEY)} label="Background removal" hint="optional: set REMOVE_BG_API_KEY" />
        </ul>
      </section>

      <section className="card p-4">
        <h2 className="mb-3 font-bold">Profile &amp; alerts</h2>
        <form action={updateProfileAction} className="grid grid-cols-2 gap-3">
          <div className="col-span-2 sm:col-span-1">
            <label className="label">Name</label>
            <input name="name" className="input" defaultValue={user.name} />
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label className="label">Email</label>
            <input className="input" value={user.email} disabled />
          </div>
          <div>
            <label className="label">SKU prefix</label>
            <input name="skuPrefix" className="input" defaultValue={s.skuPrefix ?? "GB"} />
          </div>
          <div>
            <label className="label">Mileage rate ($/mile)</label>
            <input name="mileageRate" className="input" inputMode="decimal" defaultValue={((s.mileageRateCents ?? 70) / 100).toFixed(3)} />
          </div>
          <label className="col-span-2 flex items-center gap-2 text-sm">
            <input type="checkbox" name="notifyPush" defaultChecked={s.notifyPush !== false} /> Push alerts on my phone
          </label>
          <label className="col-span-2 flex items-center gap-2 text-sm">
            <input type="checkbox" name="notifyEmail" defaultChecked={!!s.notifyEmail} /> Email alerts
          </label>
          <button className="btn btn-primary col-span-2 sm:col-span-1">Save</button>
        </form>
        <div className="mt-4 border-t border-app pt-4">
          <PushToggle publicKey={process.env.VAPID_PUBLIC_KEY ?? ""} />
        </div>
      </section>

      <section>
        <h2 className="mb-1 font-bold">Marketplaces</h2>
        <p className="muted mb-3 text-sm">
          Pick how each one works. Markups let you price higher where fees are higher (e.g. +10% on Poshmark).
        </p>
        {ebayStatus === "connected" && <p className="mb-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">eBay connected.</p>}
        {ebayStatus === "error" && <p className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">eBay sign-in failed. Try again.</p>}
        {groups.map((g) => (
          <div key={g.id} className="mb-4">
            <h3 className="muted mb-2 text-xs font-bold uppercase tracking-wide">{g.label}</h3>
            <div className="grid gap-3 lg:grid-cols-2">
              {conns
                .filter((c) => isMarketplaceId(c.marketplace) && MARKETPLACES[c.marketplace].group === g.id)
                .sort((a, b) => marketplaceRank(a.marketplace) - marketplaceRank(b.marketplace))
                .map((c) => {
                  const m = MARKETPLACES[c.marketplace as keyof typeof MARKETPLACES];
                  const needsOauth = c.marketplace === "ebay" && c.mode === "api";
                  return (
                    <details key={c.id} className="card p-4">
                      <summary className="flex cursor-pointer items-center gap-2">
                        <span className="h-3 w-3 rounded-full" style={{ background: m.color }} />
                        <span className="font-semibold">{m.name}</span>
                        <span className="muted ml-auto text-xs">{MODE_LABELS[c.mode as ConnectionMode].split(" (")[0]}</span>
                        {needsOauth && c.status !== "connected" && <span className="text-xs font-semibold text-red-600">Not connected</span>}
                      </summary>
                      <form action={updateConnectionAction.bind(null, c.marketplace)} className="mt-3 grid grid-cols-2 gap-3">
                        <div className="col-span-2">
                          <label className="label">Mode</label>
                          <select name="mode" className="input" defaultValue={c.mode}>
                            {m.modes.map((mode) => (
                              <option key={mode} value={mode} disabled={mode === "api" && !apiConfigured(m.id)}>
                                {MODE_LABELS[mode]}
                                {mode === "api" && !apiConfigured(m.id) ? " - add API keys first" : ""}
                              </option>
                            ))}
                          </select>
                          {m.requiresApproval && <p className="muted mt-1 text-xs">Why no API: {m.requiresApproval}.</p>}
                          {!m.listsItems && <p className="muted mt-1 text-xs">Consignment: record payouts as sales; nothing gets listed.</p>}
                        </div>
                        <div>
                          <label className="label">Markup %</label>
                          <input name="markupPercent" className="input" inputMode="decimal" defaultValue={c.settings.markupPercent ?? 0} />
                        </div>
                        <div>
                          <label className="label">Plus flat $</label>
                          <input name="markupFlat" className="input" inputMode="decimal" defaultValue={((c.settings.markupFlatCents ?? 0) / 100).toFixed(2)} />
                        </div>
                        <div className="col-span-2">
                          <label className="label">Rounding</label>
                          <select name="rounding" className="input" defaultValue={c.settings.rounding ?? "none"}>
                            <option value="none">None</option>
                            <option value="whole">Up to whole dollar ($24)</option>
                            <option value="99">Up to .99 ($23.99)</option>
                            <option value="5">Up to nearest $5</option>
                          </select>
                        </div>
                        <label className="col-span-2 flex items-center gap-2 text-sm">
                          <input type="checkbox" name="autoDelist" defaultChecked={c.settings.autoDelist !== false} /> Auto-delist here when it sells elsewhere
                        </label>
                        <p className="muted col-span-2 text-xs">Fee estimate: {m.fees.note.replace(/\.$/, "")}. {m.fees.verifiedAt ? `Checked ${m.fees.verifiedAt}.` : "Not verified."} Always editable per sale.</p>
                        <div className="col-span-2 flex flex-wrap gap-2">
                          <button className="btn btn-sm btn-primary">Save</button>
                          {needsOauth && (
                            <a className="btn btn-sm" href="/api/ebay/connect">
                              {c.status === "connected" ? "Reconnect eBay" : "Connect eBay account"}
                            </a>
                          )}
                          {needsOauth && c.status === "connected" && (
                            <button className="btn btn-sm btn-danger" formAction={disconnectAction.bind(null, c.marketplace)}>
                              Disconnect
                            </button>
                          )}
                        </div>
                      </form>
                    </details>
                  );
                })}
            </div>
          </div>
        ))}
      </section>

      <section id="templates">
        <h2 className="mb-1 font-bold">AI listing templates</h2>
        <p className="muted mb-3 text-sm">Tone, layout, and a footer added to every description.</p>
        <div className="grid gap-3 lg:grid-cols-2">
          {[...templates, null].map((t) => (
            <form key={t?.id ?? "new"} action={saveTemplateAction.bind(null, t?.id ?? null)} className="card flex flex-col gap-3 p-4">
              <div className="flex items-center gap-2">
                <input name="name" className="input" defaultValue={t?.name ?? ""} placeholder="New template name" required />
                {t && s.defaultTemplateId === t.id && <span className="text-xs font-bold text-crust-600">DEFAULT</span>}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Tone</label>
                  <input name="tone" className="input" defaultValue={t?.tone ?? "friendly"} placeholder="hype, minimal, luxury…" />
                </div>
                <div>
                  <label className="label">Style</label>
                  <select name="style" className="input" defaultValue={t?.style ?? "bullets"}>
                    <option value="bullets">Bullet points</option>
                    <option value="paragraph">Paragraphs</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="label">Footer (shipping / bundle policy)</label>
                <textarea name="footer" className="input" style={{ minHeight: 70 }} defaultValue={t?.footer ?? ""} />
              </div>
              <div>
                <label className="label">Extra instructions for the AI</label>
                <input name="extraInstructions" className="input" defaultValue={t?.extraInstructions ?? ""} placeholder="Always mention vintage era if visible" />
              </div>
              {t && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="makeDefault" defaultChecked={s.defaultTemplateId === t.id} /> Use by default
                </label>
              )}
              <div className="flex gap-2">
                <button className="btn btn-sm btn-primary">{t ? "Save" : "Add template"}</button>
                {t && s.defaultTemplateId !== t.id && (
                  <button className="btn btn-sm btn-danger" formAction={deleteTemplateAction.bind(null, t.id)}>
                    Delete
                  </button>
                )}
              </div>
            </form>
          ))}
        </div>
      </section>

      <section id="extension" className="card p-4">
        <h2 className="mb-1 font-bold">Browser extension</h2>
        <p className="muted mb-3 text-sm">
          Posts to Poshmark, Mercari and Depop from your own logged-in Chrome: it fills the form, you click List. Install it from the
          repo&apos;s <code>extension/</code> folder (chrome://extensions → Developer mode → Load unpacked), then paste a token into it.
        </p>
        <ExtensionPairing appUrl={process.env.APP_URL ?? ""} tokens={tokens.map((t) => ({ id: t.id, createdAt: t.createdAt.toISOString(), lastUsedAt: t.lastUsedAt?.toISOString() ?? null }))} />
      </section>

      <section className="card p-4">
        <h2 className="mb-1 font-bold">Sale detection from email</h2>
        <p className="muted text-sm">
          Poshmark, Mercari, Depop and the rest email you when something sells. With IMAP set up, the background worker reads those emails every
          5 minutes, records the sale, and starts delisting everywhere else. For Gmail: turn on 2-step verification, create an App Password,
          and set IMAP_USER / IMAP_PASSWORD. Sales it can&apos;t match to an item show up in Sales marked for review.
        </p>
      </section>

      <form action={logout}>
        <button className="btn w-full">Sign out</button>
      </form>
    </div>
  );
}

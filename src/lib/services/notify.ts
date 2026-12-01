import * as webpush from "web-push";
import nodemailer from "nodemailer";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";

let vapidReady = false;
function setupVapid() {
  if (vapidReady) return true;
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return false;
  webpush.setVapidDetails(VAPID_SUBJECT || "mailto:admin@example.com", VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  vapidReady = true;
  return true;
}

export async function logActivity(
  userId: string,
  message: string,
  opts: { itemId?: string | null; ruleId?: string | null; marketplace?: string | null; level?: "info" | "warn" | "error" } = {},
) {
  await db.insert(schema.activityLog).values({
    userId,
    message,
    itemId: opts.itemId ?? null,
    ruleId: opts.ruleId ?? null,
    marketplace: opts.marketplace ?? null,
    level: opts.level ?? "info",
  });
}

/** In-app notification + phone push + optional email. Never throws. */
export async function notify(userId: string, n: { title: string; body?: string; url?: string }) {
  try {
    await db.insert(schema.notifications).values({ userId, title: n.title, body: n.body ?? "", url: n.url ?? null });
    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
    const prefs = user?.settings ?? {};

    if (prefs.notifyPush !== false && setupVapid()) {
      const subs = await db.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, userId));
      await Promise.all(
        subs.map(async (s) => {
          try {
            await webpush.sendNotification(
              { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
              JSON.stringify({ title: n.title, body: n.body ?? "", url: n.url ?? "/" }),
            );
          } catch (err) {
            const code = (err as { statusCode?: number }).statusCode;
            // 404/410: the phone unsubscribed or the app was removed. Clean up.
            if (code === 404 || code === 410) await db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.id, s.id));
            else console.error("push failed", code);
          }
        }),
      );
    }

    if (prefs.notifyEmail && process.env.SMTP_HOST && (process.env.ALERT_EMAIL_TO || user?.email)) {
      const t = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
      });
      const link = n.url ? `${process.env.APP_URL ?? ""}${n.url}` : "";
      await t.sendMail({
        from: process.env.SMTP_USER || "getbready@localhost",
        to: process.env.ALERT_EMAIL_TO || user!.email,
        subject: `GetBready: ${n.title}`,
        text: `${n.body ?? ""}\n\n${link}`.trim(),
      });
    }
  } catch (err) {
    console.error("notify failed", err);
  }
}

import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { MARKETPLACES, MARKETPLACE_IDS } from "@/lib/marketplaces/registry";
import { handleSaleEmail } from "@/lib/services/sale-emails";

const DOMAINS = [...new Set(MARKETPLACE_IDS.flatMap((m) => MARKETPLACES[m].saleEmailFrom))];

export function imapConfigured() {
  return Boolean(process.env.IMAP_HOST && process.env.IMAP_USER && process.env.IMAP_PASSWORD);
}

/** Check the inbox for marketplace emails from the last 3 days. Already-seen messages are skipped. */
export async function pollSaleEmails(userId: string) {
  const client = new ImapFlow({
    host: process.env.IMAP_HOST!,
    port: Number(process.env.IMAP_PORT || 993),
    secure: true,
    auth: { user: process.env.IMAP_USER!, pass: process.env.IMAP_PASSWORD! },
    logger: false,
  });
  const counts = { sale: 0, ignored: 0, duplicate: 0 };
  await client.connect();
  try {
    const lock = await client.getMailboxLock("INBOX");
    try {
      const since = new Date(Date.now() - 3 * 86_400_000);
      for (const domain of DOMAINS) {
        const uids = await client.search({ since, from: domain }, { uid: true });
        if (!uids || !uids.length) continue;
        for await (const msg of client.fetch(uids, { source: true, envelope: true }, { uid: true })) {
          if (!msg.source) continue;
          const mail = await simpleParser(msg.source);
          const result = await handleSaleEmail(userId, {
            messageId: mail.messageId ?? `${domain}:${msg.uid}`,
            from: mail.from?.value[0]?.address ?? "",
            subject: mail.subject ?? "",
            text: mail.text ?? (typeof mail.html === "string" ? mail.html.replace(/<[^>]+>/g, " ") : ""),
            date: mail.date ?? new Date(),
          });
          counts[result]++;
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => client.close());
  }
  return counts;
}

// Prints fresh secrets for .env. Run: npm run setup
import * as webpush from "web-push";
import { randomBytes } from "node:crypto";

const vapid = webpush.generateVAPIDKeys();
console.log(`# Paste these into your .env (or your host's environment variables)
SESSION_SECRET=${randomBytes(32).toString("hex")}
VAPID_PUBLIC_KEY=${vapid.publicKey}
VAPID_PRIVATE_KEY=${vapid.privateKey}
`);

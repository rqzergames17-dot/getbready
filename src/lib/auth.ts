import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { sha256 } from "./crypto";

const COOKIE = "gb_session";
const MAX_AGE = 60 * 60 * 24 * 30; // 30 days

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET is not set");
  return new TextEncoder().encode(s);
}

export { hashPassword, verifyPassword } from "./auth-hash";

export async function createSession(userId: string) {
  const token = await new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function destroySession() {
  (await cookies()).delete(COOKIE);
}

async function userIdFromCookie(): Promise<string | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

/** Browser extension authenticates with "Authorization: Bearer <token>". */
async function userIdFromBearer(): Promise<string | null> {
  const auth = (await headers()).get("authorization");
  if (!auth?.startsWith("Bearer ")) return null;
  const hash = sha256(auth.slice(7).trim());
  const [row] = await db.select().from(schema.apiTokens).where(eq(schema.apiTokens.tokenHash, hash)).limit(1);
  if (!row) return null;
  await db.update(schema.apiTokens).set({ lastUsedAt: new Date() }).where(eq(schema.apiTokens.id, row.id));
  return row.userId;
}

export async function currentUser() {
  const id = (await userIdFromCookie()) ?? (await userIdFromBearer());
  if (!id) return null;
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, id)).limit(1);
  return user ?? null;
}

/** For pages and server actions: redirects to /login when signed out. */
export async function requireUser() {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

export class UnauthorizedError extends Error {}

/** For API routes: throws instead of redirecting. */
export async function requireApiUser() {
  const user = await currentUser();
  if (!user) throw new UnauthorizedError("Not signed in");
  return user;
}

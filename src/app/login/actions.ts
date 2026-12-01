"use server";
import { count, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { createSession, destroySession, hashPassword, verifyPassword } from "@/lib/auth";
import { ensureConnections } from "@/lib/services/connections";
import { seedDefaults } from "@/lib/services/defaults";

export type AuthState = { error?: string };

export async function login(_: AuthState, form: FormData): Promise<AuthState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  if (!user || !(await verifyPassword(password, user.passwordHash))) return { error: "Wrong email or password" };
  await createSession(user.id);
  redirect("/");
}

/** First-run only: creates the owner account. Disabled once any user exists. */
export async function signup(_: AuthState, form: FormData): Promise<AuthState> {
  const [{ n }] = await db.select({ n: count() }).from(schema.users);
  if (n > 0) return { error: "An account already exists. Sign in instead." };
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const name = String(form.get("name") ?? "").trim();
  const password = String(form.get("password") ?? "");
  if (!email.includes("@")) return { error: "Enter a valid email" };
  if (password.length < 8) return { error: "Password must be at least 8 characters" };
  const [user] = await db
    .insert(schema.users)
    .values({ email, name, passwordHash: await hashPassword(password), settings: { notifyPush: true, skuPrefix: "GB", nextSkuNumber: 1, mileageRateCents: 70 } })
    .returning();
  await ensureConnections(user.id);
  await seedDefaults(user.id);
  await createSession(user.id);
  redirect("/");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}

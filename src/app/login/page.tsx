import { count } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { currentUser } from "@/lib/auth";
import { AuthForm } from "./form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  const [{ n }] = await db.select({ n: count() }).from(schema.users);
  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6">
      <div className="mb-8 flex items-center gap-3">
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-crust-500 text-2xl font-extrabold text-white">B</span>
        <div>
          <div className="text-2xl font-extrabold tracking-tight">GetBready</div>
          <div className="muted text-sm">List faster. Sell everywhere. Know your profit.</div>
        </div>
      </div>
      <AuthForm mode={n === 0 ? "signup" : "login"} />
    </div>
  );
}

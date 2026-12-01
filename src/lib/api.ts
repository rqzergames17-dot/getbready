import { NextResponse } from "next/server";
import { requireApiUser, UnauthorizedError } from "./auth";
import type { User } from "@/db/schema";

/** Wrap an API handler: auth + consistent JSON errors. */
export function withUser<Ctx>(handler: (req: Request, user: User, ctx: Ctx) => Promise<Response>) {
  return async (req: Request, ctx: Ctx) => {
    try {
      const user = await requireApiUser();
      return await handler(req, user, ctx);
    } catch (err) {
      if (err instanceof UnauthorizedError) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
      console.error(err);
      return NextResponse.json({ error: (err as Error).message || "Something went wrong" }, { status: 500 });
    }
  };
}

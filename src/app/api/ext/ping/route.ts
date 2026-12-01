import { NextResponse } from "next/server";
import { withUser } from "@/lib/api";

export const GET = withUser(async (_req, user) => NextResponse.json({ ok: true, email: user.email, name: user.name }));

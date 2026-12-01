import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { readFile } from "@/lib/storage";
import { verifySignature } from "@/lib/signed-url";

export async function GET(req: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const key = (await params).key.join("/");
  const url = new URL(req.url);
  let allowed = verifySignature(key, url.searchParams.get("exp"), url.searchParams.get("sig"));
  if (!allowed) {
    const user = await currentUser();
    allowed = Boolean(user && key.startsWith(`${user.id}/`));
  }
  if (!allowed) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const data = await readFile(key);
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": key.endsWith(".png") ? "image/png" : "image/jpeg",
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    });
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}

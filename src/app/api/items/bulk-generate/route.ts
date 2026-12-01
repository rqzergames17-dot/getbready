import { NextResponse } from "next/server";
import { withUser } from "@/lib/api";
import { generateForItem } from "@/lib/services/ai";

export const maxDuration = 300;

// Body: { ids: string[], overwrite?: boolean }. Runs 3 at a time.
export const POST = withUser(async (req, user) => {
  const { ids, overwrite } = (await req.json()) as { ids: string[]; overwrite?: boolean };
  const queue = [...ids.slice(0, 50)];
  const results: Array<{ id: string; ok: boolean; error?: string }> = [];
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        try {
          await generateForItem(user, id, { overwrite });
          results.push({ id, ok: true });
        } catch (err) {
          results.push({ id, ok: false, error: (err as Error).message });
        }
      }
    }),
  );
  return NextResponse.json({ results });
});

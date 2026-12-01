import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { Empty, PageHeader } from "@/components/ui";
import { markAllReadAction } from "../actions";

export default async function NotificationsPage() {
  const user = await requireUser();
  const rows = await db
    .select()
    .from(schema.notifications)
    .where(eq(schema.notifications.userId, user.id))
    .orderBy(desc(schema.notifications.createdAt))
    .limit(100);
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Notifications"
        action={
          <form action={markAllReadAction}>
            <button className="btn btn-sm">Mark all read</button>
          </form>
        }
      />
      {rows.length === 0 ? (
        <Empty title="All quiet">Sales, delist alerts, and automation results show up here and on your phone.</Empty>
      ) : (
        <div className="card divide-y divide-[var(--border)]">
          {rows.map((n) => {
            const body = (
              <>
                <div className="flex items-center gap-2">
                  {!n.readAt && <span className="h-2 w-2 shrink-0 rounded-full bg-crust-500" />}
                  <span className="text-sm font-semibold">{n.title}</span>
                </div>
                {n.body && <p className="muted mt-0.5 whitespace-pre-line text-sm">{n.body}</p>}
                <p className="muted mt-1 text-xs">{n.createdAt.toLocaleString()}</p>
              </>
            );
            return n.url ? (
              <Link key={n.id} href={n.url} className="block p-3">{body}</Link>
            ) : (
              <div key={n.id} className="p-3">{body}</div>
            );
          })}
        </div>
      )}
    </div>
  );
}

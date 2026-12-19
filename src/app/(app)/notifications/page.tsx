import { and, count, desc, eq, isNull, sql } from "drizzle-orm";
import type { Metadata } from "next";
import { db } from "@/db";
import { notifications, tasks, users } from "@/db/schema";
import { NotificationsView } from "./notifications-view";
import { requireCurrent } from "@/lib/current";

export const metadata: Metadata = { title: "Notifications" };

const PAGE_SIZE = 50;
type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const cur = await requireCurrent();
  const sp = await searchParams;
  const unreadOnly = one(sp.unread) === "1";
  const page = Math.min(10_000, Math.max(1, Number.parseInt(one(sp.page), 10) || 1));
  const mine = and(eq(notifications.userId, cur.userId), eq(notifications.workspaceId, cur.workspaceId));
  const where = and(mine, unreadOnly ? isNull(notifications.readAt) : undefined);

  const [rows, [{ total }], [{ unread }]] = await Promise.all([
    db
      .select({
        id: notifications.id,
        event: notifications.event,
        title: notifications.title,
        body: notifications.body,
        createdAt: notifications.createdAt,
        readAt: notifications.readAt,
        seqNo: tasks.seqNo,
        actorName: sql<string | null>`trim(${users.firstName} || ' ' || ${users.lastName})`,
        actorAvatar: users.avatarUrl,
      })
      .from(notifications)
      .leftJoin(tasks, and(eq(tasks.id, notifications.taskId), eq(tasks.workspaceId, cur.workspaceId)))
      .leftJoin(users, eq(users.id, notifications.actorId))
      .where(where)
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.select({ total: count() }).from(notifications).where(where),
    db.select({ unread: count() }).from(notifications).where(and(mine, isNull(notifications.readAt))),
  ]);

  return <NotificationsView rows={rows} total={total} unread={unread} page={page} pageSize={PAGE_SIZE} unreadOnly={unreadOnly} />;
}

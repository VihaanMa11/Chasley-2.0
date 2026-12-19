"use server";

import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { notifications, tasks } from "@/db/schema";
import { requireCurrent } from "@/lib/current";
import { filterConds, visibilityCond } from "@/server/tasks";

export async function searchTasks(q: string) {
  const cur = await requireCurrent();
  if (q.trim().length < 2) return [];
  return db
    .select({ seqNo: tasks.seqNo, title: tasks.title, status: tasks.status })
    .from(tasks)
    .where(and(...filterConds(cur, { q }), visibilityCond(cur), isNull(tasks.deletedAt)))
    .orderBy(asc(tasks.dueAt))
    .limit(12);
}

export async function markAllNotificationsRead() {
  const cur = await requireCurrent();
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, cur.userId), isNull(notifications.readAt)));
}

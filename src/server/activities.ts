import { and, count, desc, eq, gte, ilike, lt, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { taskUpdates, tasks, users } from "@/db/schema";
import { rangeFor, type RangePreset } from "@/lib/time";
import type { Actor } from "./actor";
import { visibilityCond } from "./tasks";

/** Activity feed: every update (created, status, comment, edit…) on tasks the person can see. */

export type ActivityFilters = {
  range: RangePreset;
  from?: string;
  to?: string;
  authorId?: string;
  q?: string;
};

export const ACTIVITY_PAGE_SIZE = 50;

const like = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

function conds(actor: Actor, f: ActivityFilters, withAuthor: boolean): SQL[] {
  const c: SQL[] = [eq(taskUpdates.workspaceId, actor.workspaceId), eq(tasks.workspaceId, actor.workspaceId), visibilityCond(actor)];
  if (f.range !== "all") {
    const { from, to } = rangeFor(f.range, actor.timezone, { from: f.from, to: f.to });
    if (from) c.push(gte(taskUpdates.createdAt, from));
    if (to) c.push(lt(taskUpdates.createdAt, to));
  }
  if (withAuthor && f.authorId) c.push(eq(taskUpdates.authorId, f.authorId));
  const q = f.q?.trim();
  if (q) {
    const num = Number(q.replace(/^t-?/i, ""));
    c.push(
      or(
        ilike(tasks.title, like(q)),
        ilike(taskUpdates.comment, like(q)),
        Number.isInteger(num) && num > 0 ? eq(tasks.seqNo, num) : undefined,
      )!,
    );
  }
  return c;
}

export async function listActivities(actor: Actor, f: ActivityFilters, page = 1) {
  const where = and(...conds(actor, f, true));
  const offset = (Math.max(1, page) - 1) * ACTIVITY_PAGE_SIZE;
  const rows = await db
    .select({
      id: taskUpdates.id,
      kind: taskUpdates.kind,
      statusFrom: taskUpdates.statusFrom,
      statusTo: taskUpdates.statusTo,
      comment: taskUpdates.comment,
      meta: taskUpdates.meta,
      createdAt: taskUpdates.createdAt,
      authorId: taskUpdates.authorId,
      authorName: sql<string>`trim(${users.firstName} || ' ' || ${users.lastName})`,
      authorAvatar: users.avatarUrl,
      taskSeqNo: tasks.seqNo,
      taskTitle: tasks.title,
      taskDeleted: sql<boolean>`${tasks.deletedAt} is not null`,
      attachmentCount: sql<number>`(select count(*)::int from task_attachments a where a.update_id = ${taskUpdates.id})`,
    })
    .from(taskUpdates)
    .innerJoin(tasks, eq(tasks.id, taskUpdates.taskId))
    .innerJoin(users, eq(users.id, taskUpdates.authorId))
    .where(where)
    .orderBy(desc(taskUpdates.createdAt), desc(taskUpdates.id))
    .limit(ACTIVITY_PAGE_SIZE)
    .offset(offset);
  const [{ total }] = await db
    .select({ total: count() })
    .from(taskUpdates)
    .innerJoin(tasks, eq(tasks.id, taskUpdates.taskId))
    .where(where);
  return { rows, total };
}

export type ActivityRow = Awaited<ReturnType<typeof listActivities>>["rows"][number];

/** Updates per person for the same filters (ignoring the person filter, so it can be used to pick one). */
export async function activityCountsByPerson(actor: Actor, f: ActivityFilters) {
  const n = sql<number>`count(*)::int`;
  return db
    .select({
      authorId: taskUpdates.authorId,
      name: sql<string>`trim(${users.firstName} || ' ' || ${users.lastName})`,
      avatarUrl: users.avatarUrl,
      count: n,
    })
    .from(taskUpdates)
    .innerJoin(tasks, eq(tasks.id, taskUpdates.taskId))
    .innerJoin(users, eq(users.id, taskUpdates.authorId))
    .where(and(...conds(actor, f, false)))
    .groupBy(taskUpdates.authorId, users.firstName, users.lastName, users.avatarUrl)
    .orderBy(desc(n), users.firstName)
    .limit(200);
}

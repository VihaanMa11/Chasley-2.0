import { and, asc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { categories, memberships, tags, tasks, users } from "@/db/schema";
import type { Actor } from "@/server/actor";
import { taskUrl } from "@/server/notify";
import { ApiError } from "./http";
import { parseTaskNumber } from "./schemas";

const assigneeU = alias(users, "api_assignee");
const assignerU = alias(users, "api_assigner");

const columns = {
  id: tasks.id,
  seqNo: tasks.seqNo,
  title: tasks.title,
  description: tasks.description,
  status: tasks.status,
  priority: tasks.priority,
  frequency: tasks.frequency,
  dueAt: tasks.dueAt,
  startedAt: tasks.startedAt,
  completedAt: tasks.completedAt,
  createdAt: tasks.createdAt,
  updatedAt: tasks.updatedAt,
  parentTaskId: tasks.parentTaskId,
  groupId: tasks.groupId,
  categoryId: tasks.categoryId,
  categoryName: categories.name,
  assigneeId: tasks.assigneeId,
  assigneeName: sql<string>`trim(${assigneeU.firstName} || ' ' || ${assigneeU.lastName})`,
  assigneeEmail: assigneeU.email,
  assignerId: tasks.assignerId,
  assignerName: sql<string>`trim(${assignerU.firstName} || ' ' || ${assignerU.lastName})`,
  assignerEmail: assignerU.email,
};

/** A page of tasks, oldest due first, plus the total matching count. */
export async function selectTasks(where: SQL | undefined, page: { limit: number; offset: number }) {
  const rows = await db
    .select(columns)
    .from(tasks)
    .innerJoin(assigneeU, eq(assigneeU.id, tasks.assigneeId))
    .innerJoin(assignerU, eq(assignerU.id, tasks.assignerId))
    .leftJoin(categories, eq(categories.id, tasks.categoryId))
    .where(where)
    .orderBy(asc(tasks.dueAt), asc(tasks.seqNo))
    .limit(page.limit)
    .offset(page.offset);
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(tasks).where(where);
  return { rows, total };
}

export async function selectTasksById(actor: Actor, ids: string[]) {
  if (!ids.length) return [];
  const { rows } = await selectTasks(and(eq(tasks.workspaceId, actor.workspaceId), inArray(tasks.id, ids)), {
    limit: ids.length,
    offset: 0,
  });
  return rows;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function taskJson(t: Awaited<ReturnType<typeof selectTasks>>["rows"][number], now = new Date()) {
  return {
    id: t.id,
    number: `T-${t.seqNo}`,
    seqNo: t.seqNo,
    title: t.title,
    description: t.description,
    status: t.status,
    overdue: t.status !== "completed" && t.dueAt.getTime() < now.getTime(),
    priority: t.priority,
    frequency: t.frequency,
    dueAt: iso(t.dueAt),
    startedAt: iso(t.startedAt),
    completedAt: iso(t.completedAt),
    createdAt: iso(t.createdAt),
    updatedAt: iso(t.updatedAt),
    category: t.categoryId ? { id: t.categoryId, name: t.categoryName } : null,
    assignee: { id: t.assigneeId, name: t.assigneeName, email: t.assigneeEmail },
    assigner: { id: t.assignerId, name: t.assignerName, email: t.assignerEmail },
    groupId: t.groupId,
    parentTaskId: t.parentTaskId,
    url: taskUrl(t.seqNo),
  };
}

/**
 * Member ids for emails, in the given order. `activeOnly` (for assigning) requires an active
 * membership; otherwise anyone who has been a member is found (for filtering).
 */
export async function memberIdsByEmail(
  actor: Actor,
  emails: string[],
  opts: { field: string; activeOnly: boolean },
): Promise<string[]> {
  const wanted = [...new Set(emails.map((e) => e.toLowerCase()))];
  if (!wanted.length) return [];
  const rows = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .innerJoin(memberships, and(eq(memberships.userId, users.id), eq(memberships.workspaceId, actor.workspaceId)))
    .where(
      and(
        inArray(users.email, wanted),
        opts.activeOnly ? and(isNull(memberships.deletedAt), eq(memberships.status, "active")) : undefined,
      ),
    );
  const byEmail = new Map(rows.map((r) => [r.email, r.id]));
  const unknown = wanted.filter((e) => !byEmail.has(e));
  if (unknown.length)
    throw new ApiError(422, "invalid", `No ${opts.activeOnly ? "active " : ""}member with email ${unknown.join(", ")}.`, [
      { field: opts.field, message: "Unknown member" },
    ]);
  return wanted.map((e) => byEmail.get(e)!);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function categoryIdFor(actor: Actor, ref: string): Promise<string> {
  const [c] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(
      and(
        eq(categories.workspaceId, actor.workspaceId),
        isNull(categories.deletedAt),
        UUID.test(ref) ? eq(categories.id, ref) : sql`lower(${categories.name}) = ${ref.toLowerCase()}`,
      ),
    )
    .limit(1);
  if (!c) throw new ApiError(422, "invalid", `Unknown category "${ref.slice(0, 100)}".`, [{ field: "category", message: "Unknown category" }]);
  return c.id;
}

export async function tagIdsFor(actor: Actor, refs: string[]): Promise<string[]> {
  if (!refs.length) return [];
  const rows = await db
    .select({ id: tags.id, name: tags.name })
    .from(tags)
    .where(and(eq(tags.workspaceId, actor.workspaceId), isNull(tags.deletedAt)));
  const out: string[] = [];
  for (const ref of refs) {
    const hit = rows.find((t) => t.id === ref || t.name.toLowerCase() === ref.toLowerCase());
    if (!hit) throw new ApiError(422, "invalid", `Unknown tag "${ref.slice(0, 100)}".`, [{ field: "tags", message: "Unknown tag" }]);
    out.push(hit.id);
  }
  return [...new Set(out)];
}

/** The task with this number in the actor's workspace, or a 404. */
export async function taskByNumber(actor: Actor, raw: string) {
  const n = parseTaskNumber(raw);
  if (!n) throw new ApiError(404, "not_found", "Task not found.");
  const [t] = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.workspaceId, actor.workspaceId), eq(tasks.seqNo, n), isNull(tasks.deletedAt)));
  if (!t) throw new ApiError(404, "not_found", "Task not found.");
  return t;
}

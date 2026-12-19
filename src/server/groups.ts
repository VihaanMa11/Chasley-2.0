import { and, asc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { categories, groupMembers, groups, memberships, tasks, users } from "@/db/schema";
import { can } from "@/lib/permissions";
import { ActionError, type Actor } from "./actor";
import type { Q } from "./notify";
import { filterConds, statusCond, type StatusTab } from "./tasks";

/**
 * Groups: shared spaces for team tasks.
 * A group is visible to admins, to its members, to its creator and, when public, to everyone.
 * Its tasks are visible to whoever can see the group.
 */

export type GroupInput = {
  name: string;
  description?: string | null;
  isPublic: boolean;
  imageUrl?: string | null;
  memberIds: string[];
};

function visibleCond(actor: Actor): SQL {
  if (actor.role === "admin") return sql`true`;
  return or(
    eq(groups.isPublic, true),
    eq(groups.createdBy, actor.userId),
    sql`exists (select 1 from group_members gm where gm.group_id = ${GROUP_ID} and gm.user_id = ${actor.userId})`,
  )!;
}

// Correlated subqueries name the outer table explicitly: in a single-table select Drizzle
// renders columns unqualified, and "id" would bind to the inner table instead.
const GROUP_ID = sql.raw(`"groups"."id"`);

const canManage = (actor: Actor, g: { createdBy: string | null }) => actor.role === "admin" || g.createdBy === actor.userId;

export async function listGroups(actor: Actor) {
  const rows = await db
    .select({
      id: groups.id,
      name: groups.name,
      description: groups.description,
      isPublic: groups.isPublic,
      imageUrl: groups.imageUrl,
      createdBy: groups.createdBy,
      createdAt: groups.createdAt,
      memberIds: sql<string[]>`coalesce((select array_agg(gm.user_id order by gm.created_at) from group_members gm where gm.group_id = ${GROUP_ID}), '{}')`,
      openCount: sql<number>`(select count(*)::int from tasks t where t.group_id = ${GROUP_ID} and t.workspace_id = ${actor.workspaceId} and t.deleted_at is null and t.status <> 'completed')`,
      overdueCount: sql<number>`(select count(*)::int from tasks t where t.group_id = ${GROUP_ID} and t.workspace_id = ${actor.workspaceId} and t.deleted_at is null and t.status <> 'completed' and t.due_at < now())`,
    })
    .from(groups)
    .where(and(eq(groups.workspaceId, actor.workspaceId), isNull(groups.deletedAt), visibleCond(actor)))
    .orderBy(asc(sql`lower(${groups.name})`));
  return rows.map((g) => ({
    ...g,
    canManage: canManage(actor, g),
    // creating a task in a group needs membership, unless the group is public (or you are an admin)
    canAddTask:
      can(actor, "task.create") &&
      can(actor, "customize.group_task") &&
      (actor.role === "admin" || g.isPublic || g.memberIds.includes(actor.userId)),
  }));
}

export type GroupSummary = Awaited<ReturnType<typeof listGroups>>[number];

async function getVisibleGroup(actor: Actor, groupId: string) {
  const [g] = await db
    .select({ id: groups.id })
    .from(groups)
    .where(and(eq(groups.id, groupId), eq(groups.workspaceId, actor.workspaceId), isNull(groups.deletedAt), visibleCond(actor)));
  return g ?? null;
}

const assigneeU = alias(users, "g_assignee_u");
const assignerU = alias(users, "g_assigner_u");

/** The tasks of one group, for anyone who can see the group. Same row shape as listTasks(). */
export async function listGroupTasks(actor: Actor, groupId: string, f: { status?: StatusTab; q?: string } = {}) {
  const g = await getVisibleGroup(actor, groupId);
  if (!g) throw new ActionError("Group not found.", "not_found");
  const base = [...filterConds(actor, { groupId: g.id, q: f.q }), isNull(tasks.deletedAt)];
  const rows = await db
    .select({
      id: tasks.id,
      seqNo: tasks.seqNo,
      title: tasks.title,
      description: tasks.description,
      status: tasks.status,
      priority: tasks.priority,
      frequency: tasks.frequency,
      dueAt: tasks.dueAt,
      completedAt: tasks.completedAt,
      createdAt: tasks.createdAt,
      deletedAt: tasks.deletedAt,
      parentTaskId: tasks.parentTaskId,
      groupId: tasks.groupId,
      seriesId: tasks.seriesId,
      categoryId: tasks.categoryId,
      categoryName: categories.name,
      categoryColor: categories.color,
      assigneeId: tasks.assigneeId,
      assigneeName: sql<string>`trim(${assigneeU.firstName} || ' ' || ${assigneeU.lastName})`,
      assigneeAvatar: assigneeU.avatarUrl,
      assignerId: tasks.assignerId,
      assignerName: sql<string>`trim(${assignerU.firstName} || ' ' || ${assignerU.lastName})`,
      tagIds: sql<string[]>`coalesce((select array_agg(tt.tag_id) from task_tags tt where tt.task_id = ${tasks.id}), '{}')`,
      checklistTotal: sql<number>`(select count(*)::int from checklist_items c where c.task_id = ${tasks.id})`,
      checklistDone: sql<number>`(select count(*)::int from checklist_items c where c.task_id = ${tasks.id} and c.done)`,
      subtaskCount: sql<number>`(select count(*)::int from tasks s where s.parent_task_id = ${tasks.id} and s.deleted_at is null)`,
    })
    .from(tasks)
    .innerJoin(assigneeU, eq(assigneeU.id, tasks.assigneeId))
    .innerJoin(assignerU, eq(assignerU.id, tasks.assignerId))
    .leftJoin(categories, eq(categories.id, tasks.categoryId))
    .where(and(...base, statusCond(f.status ?? "all")))
    .orderBy(asc(tasks.dueAt))
    .limit(500);

  const [counts] = await db
    .select({
      overdue: sql<number>`count(*) filter (where ${statusCond("overdue")})::int`,
      pending: sql<number>`count(*) filter (where ${statusCond("pending")})::int`,
      in_progress: sql<number>`count(*) filter (where ${statusCond("in_progress")})::int`,
      completed: sql<number>`count(*) filter (where ${statusCond("completed")})::int`,
      total: sql<number>`count(*)::int`,
    })
    .from(tasks)
    .where(and(...base));
  return { rows, counts };
}

// ------------------------------------------------------------------ mutations

async function checkMembers(q: Q, actor: Actor, ids: string[]): Promise<string[]> {
  const unique = [...new Set(ids)];
  if (!unique.length) return [];
  const rows = await q
    .select({ id: memberships.userId })
    .from(memberships)
    .where(
      and(
        eq(memberships.workspaceId, actor.workspaceId),
        inArray(memberships.userId, unique),
        isNull(memberships.deletedAt),
        eq(memberships.status, "active"),
      ),
    );
  if (rows.length !== unique.length) throw new ActionError("Someone you picked is not an active member.");
  return unique;
}

/** Only images uploaded to this workspace's own storage can be a group picture. */
function checkImageUrl(actor: Actor, url: string | null | undefined): string | null {
  if (!url) return null;
  const ok =
    url.startsWith(`/api/files/${actor.workspaceId}/`) &&
    !url.includes("..") &&
    /^\/api\/files\/[a-zA-Z0-9/_.-]+\.(png|jpe?g|gif|webp)$/i.test(url);
  if (!ok) throw new ActionError("Use a PNG, JPG, GIF or WebP image.");
  return url;
}

function clean(input: GroupInput) {
  const name = input.name.trim();
  if (!name) throw new ActionError("Give the group a name.");
  if (name.length > 100) throw new ActionError("The name can be up to 100 characters.");
  const description = input.description?.trim() || null;
  if (description && description.length > 500) throw new ActionError("The description can be up to 500 characters.");
  return { name, description };
}

export async function createGroup(actor: Actor, input: GroupInput) {
  if (!can(actor, "customize.group")) throw new ActionError("You can't create groups.", "forbidden");
  const { name, description } = clean(input);
  const imageUrl = checkImageUrl(actor, input.imageUrl);
  return db.transaction(async (tx) => {
    // the creator is always a member, so they can add tasks to their own group
    const memberIds = await checkMembers(tx, actor, [actor.userId, ...input.memberIds]);
    const [g] = await tx
      .insert(groups)
      .values({ workspaceId: actor.workspaceId, name, description, isPublic: input.isPublic, imageUrl, createdBy: actor.userId })
      .returning();
    await tx.insert(groupMembers).values(memberIds.map((userId) => ({ groupId: g.id, userId })));
    return g;
  });
}

async function getManagedGroup(q: Q, actor: Actor, groupId: string) {
  const [g] = await q
    .select()
    .from(groups)
    .where(and(eq(groups.id, groupId), eq(groups.workspaceId, actor.workspaceId), isNull(groups.deletedAt)));
  if (!g) throw new ActionError("Group not found.", "not_found");
  if (!canManage(actor, g)) throw new ActionError("Only the group's creator or an admin can change it.", "forbidden");
  return g;
}

export async function updateGroup(actor: Actor, groupId: string, input: GroupInput) {
  const { name, description } = clean(input);
  const imageUrl = checkImageUrl(actor, input.imageUrl);
  return db.transaction(async (tx) => {
    const g = await getManagedGroup(tx, actor, groupId);
    const memberIds = await checkMembers(tx, actor, input.memberIds);
    await tx.update(groups).set({ name, description, isPublic: input.isPublic, imageUrl }).where(eq(groups.id, g.id));
    const current = await tx.select({ id: groupMembers.userId }).from(groupMembers).where(eq(groupMembers.groupId, g.id));
    const have = new Set(current.map((m) => m.id));
    const want = new Set(memberIds);
    const removed = [...have].filter((id) => !want.has(id));
    const added = memberIds.filter((id) => !have.has(id));
    if (removed.length)
      await tx.delete(groupMembers).where(and(eq(groupMembers.groupId, g.id), inArray(groupMembers.userId, removed)));
    if (added.length) await tx.insert(groupMembers).values(added.map((userId) => ({ groupId: g.id, userId })));
    return g.id;
  });
}

/** Soft delete. The group's tasks stay where they are. */
export async function deleteGroup(actor: Actor, groupId: string) {
  const g = await getManagedGroup(db, actor, groupId);
  await db.update(groups).set({ deletedAt: new Date() }).where(eq(groups.id, g.id));
}

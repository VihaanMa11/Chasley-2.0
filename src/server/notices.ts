import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { noticeReads, notices, users } from "@/db/schema";
import { can } from "@/lib/permissions";
import { ActionError, type Actor } from "./actor";

/**
 * Notice board: announcements for the whole workspace. Posting needs notices.post;
 * the author or an admin can edit, pin or remove a notice. Read state is per person.
 */

export type NoticeInput = { title: string; body: string; pinned: boolean };

// outer reference spelled out: in a single-table select Drizzle renders columns unqualified
const NOTICE_ID = sql.raw(`"notices"."id"`);
const unreadCond = (actor: Actor) =>
  sql`not exists (select 1 from notice_reads r where r.notice_id = ${NOTICE_ID} and r.user_id = ${actor.userId})`;

export async function listNotices(actor: Actor) {
  const rows = await db
    .select({
      id: notices.id,
      title: notices.title,
      body: notices.body,
      pinned: notices.pinned,
      createdAt: notices.createdAt,
      createdBy: notices.createdBy,
      authorName: sql<string | null>`trim(${users.firstName} || ' ' || ${users.lastName})`,
      authorAvatar: users.avatarUrl,
      unread: sql<boolean>`${unreadCond(actor)}`,
    })
    .from(notices)
    .leftJoin(users, eq(users.id, notices.createdBy))
    .where(and(eq(notices.workspaceId, actor.workspaceId), isNull(notices.deletedAt)))
    .orderBy(desc(notices.pinned), desc(notices.createdAt))
    .limit(500);
  return rows.map((n) => ({ ...n, canManage: canManage(actor, n) }));
}

export type NoticeRow = Awaited<ReturnType<typeof listNotices>>[number];

export async function unreadNoticeCount(actor: Actor): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notices)
    .where(and(eq(notices.workspaceId, actor.workspaceId), isNull(notices.deletedAt), unreadCond(actor)));
  return r?.n ?? 0;
}

const canManage = (actor: Actor, n: { createdBy: string | null }) =>
  actor.role === "admin" || (n.createdBy === actor.userId && can(actor, "notices.post"));

function clean(input: NoticeInput) {
  const title = input.title.trim();
  const body = input.body.trim();
  if (!title) throw new ActionError("Give the notice a title.");
  if (!body) throw new ActionError("Write the notice.");
  return { title, body, pinned: input.pinned };
}

async function getNotice(actor: Actor, id: string) {
  const [n] = await db
    .select({ id: notices.id, createdBy: notices.createdBy })
    .from(notices)
    .where(and(eq(notices.id, id), eq(notices.workspaceId, actor.workspaceId), isNull(notices.deletedAt)));
  if (!n) throw new ActionError("Notice not found.", "not_found");
  return n;
}

async function getManagedNotice(actor: Actor, id: string) {
  const n = await getNotice(actor, id);
  if (!canManage(actor, n)) throw new ActionError("Only the author or an admin can change this notice.", "forbidden");
  return n;
}

export async function createNotice(actor: Actor, input: NoticeInput) {
  if (!can(actor, "notices.post")) throw new ActionError("You can't post notices.", "forbidden");
  return db.transaction(async (tx) => {
    const [n] = await tx
      .insert(notices)
      .values({ workspaceId: actor.workspaceId, createdBy: actor.userId, ...clean(input) })
      .returning({ id: notices.id });
    // your own notice is never "unread" for you
    await tx.insert(noticeReads).values({ noticeId: n.id, userId: actor.userId });
    return n.id;
  });
}

export async function updateNotice(actor: Actor, id: string, input: NoticeInput) {
  const n = await getManagedNotice(actor, id);
  await db.update(notices).set(clean(input)).where(eq(notices.id, n.id));
}

export async function setNoticePinned(actor: Actor, id: string, pinned: boolean) {
  const n = await getManagedNotice(actor, id);
  await db.update(notices).set({ pinned }).where(eq(notices.id, n.id));
}

export async function deleteNotice(actor: Actor, id: string) {
  const n = await getManagedNotice(actor, id);
  await db.update(notices).set({ deletedAt: new Date() }).where(eq(notices.id, n.id));
}

export async function markNoticeRead(actor: Actor, id: string) {
  const n = await getNotice(actor, id);
  await db.insert(noticeReads).values({ noticeId: n.id, userId: actor.userId }).onConflictDoNothing();
}

export async function markAllNoticesRead(actor: Actor) {
  await db.execute(sql`
    insert into notice_reads (notice_id, user_id)
    select n.id, ${actor.userId}::uuid from notices n
     where n.workspace_id = ${actor.workspaceId} and n.deleted_at is null
    on conflict do nothing`);
}

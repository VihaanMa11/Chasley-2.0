import { and, asc, desc, eq, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { ideaShares, ideas, memberships, users } from "@/db/schema";
import { ActionError, type Actor } from "./actor";
import type { Q } from "./notify";

/**
 * Idea board: everyone keeps their own ideas and can share each one with colleagues.
 * Only the author can change, share or delete an idea; people it is shared with can read it.
 */

export const IDEA_TABS = ["mine", "shared"] as const;
export type IdeaTab = (typeof IDEA_TABS)[number];
export const IDEA_SORTS = ["newest", "oldest", "title"] as const;
export type IdeaSort = (typeof IDEA_SORTS)[number];

export type IdeaInput = { title: string; description?: string | null; category: string; shareWith: string[] };

// outer reference spelled out: in a single-table select Drizzle renders columns unqualified
const IDEA_ID = sql.raw(`"ideas"."id"`);
const like = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;
const sharedWithMe = (actor: Actor) =>
  sql`exists (select 1 from idea_shares s where s.idea_id = ${IDEA_ID} and s.user_id = ${actor.userId})`;

export async function listIdeas(actor: Actor, f: { tab: IdeaTab; sort: IdeaSort; q?: string; category?: string }) {
  const q = f.q?.trim();
  const base = [eq(ideas.workspaceId, actor.workspaceId), isNull(ideas.deletedAt)];
  const tabCond =
    f.tab === "mine" ? eq(ideas.createdBy, actor.userId) : and(ne(ideas.createdBy, actor.userId), sharedWithMe(actor));
  const order =
    f.sort === "oldest" ? [asc(ideas.createdAt)] : f.sort === "title" ? [asc(sql`lower(${ideas.title})`), desc(ideas.createdAt)] : [desc(ideas.createdAt)];
  const rows = await db
    .select({
      id: ideas.id,
      title: ideas.title,
      description: ideas.description,
      category: ideas.category,
      createdAt: ideas.createdAt,
      updatedAt: ideas.updatedAt,
      createdBy: ideas.createdBy,
      ownerName: sql<string>`trim(${users.firstName} || ' ' || ${users.lastName})`,
      ownerAvatar: users.avatarUrl,
      sharedWith: sql<string[]>`coalesce((select array_agg(s.user_id) from idea_shares s where s.idea_id = ${IDEA_ID}), '{}')`,
    })
    .from(ideas)
    .innerJoin(users, eq(users.id, ideas.createdBy))
    .where(
      and(
        ...base,
        tabCond,
        f.category ? eq(ideas.category, f.category) : undefined,
        q ? or(ilike(ideas.title, like(q)), ilike(ideas.description, like(q))) : undefined,
      ),
    )
    .orderBy(...order)
    .limit(1000);

  const [counts] = await db
    .select({
      mine: sql<number>`count(*) filter (where ${ideas.createdBy} = ${actor.userId})::int`,
      shared: sql<number>`count(*) filter (where ${ideas.createdBy} <> ${actor.userId} and ${sharedWithMe(actor)})::int`,
    })
    .from(ideas)
    .where(and(...base));

  const categories = await db
    .selectDistinct({ name: ideas.category })
    .from(ideas)
    .where(and(...base, or(eq(ideas.createdBy, actor.userId), sharedWithMe(actor))))
    .orderBy(asc(ideas.category));

  return { rows, counts, categories: categories.map((c) => c.name) };
}

export type IdeaRow = Awaited<ReturnType<typeof listIdeas>>["rows"][number];

async function checkShares(q: Q, actor: Actor, ids: string[]): Promise<string[]> {
  const unique = [...new Set(ids)].filter((id) => id !== actor.userId);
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

function clean(input: IdeaInput) {
  const title = input.title.trim();
  if (!title) throw new ActionError("Give the idea a title.");
  return { title, description: input.description?.trim() || null, category: input.category.trim() || "General" };
}

async function getOwnIdea(q: Q, actor: Actor, id: string) {
  const [i] = await q
    .select({ id: ideas.id, createdBy: ideas.createdBy })
    .from(ideas)
    .where(and(eq(ideas.id, id), eq(ideas.workspaceId, actor.workspaceId), isNull(ideas.deletedAt)));
  if (!i) throw new ActionError("Idea not found.", "not_found");
  if (i.createdBy !== actor.userId) throw new ActionError("Only the author can change this idea.", "forbidden");
  return i;
}

export async function createIdea(actor: Actor, input: IdeaInput) {
  const values = clean(input);
  return db.transaction(async (tx) => {
    const share = await checkShares(tx, actor, input.shareWith);
    const [i] = await tx
      .insert(ideas)
      .values({ workspaceId: actor.workspaceId, createdBy: actor.userId, ...values })
      .returning({ id: ideas.id });
    if (share.length) await tx.insert(ideaShares).values(share.map((userId) => ({ ideaId: i.id, userId })));
    return i.id;
  });
}

export async function updateIdea(actor: Actor, id: string, input: IdeaInput) {
  const values = clean(input);
  await db.transaction(async (tx) => {
    const i = await getOwnIdea(tx, actor, id);
    const share = await checkShares(tx, actor, input.shareWith);
    await tx.update(ideas).set({ ...values, updatedAt: new Date() }).where(eq(ideas.id, i.id));
    await tx.delete(ideaShares).where(eq(ideaShares.ideaId, i.id));
    if (share.length) await tx.insert(ideaShares).values(share.map((userId) => ({ ideaId: i.id, userId })));
  });
}

export async function deleteIdea(actor: Actor, id: string) {
  const i = await getOwnIdea(db, actor, id);
  await db.update(ideas).set({ deletedAt: new Date() }).where(eq(ideas.id, i.id));
}

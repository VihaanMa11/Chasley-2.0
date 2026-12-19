import { and, asc, desc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { links, users } from "@/db/schema";
import { can } from "@/lib/permissions";
import { ActionError, type Actor } from "./actor";

/** Company links: a shared, categorised list of useful URLs. Everyone in the workspace can see them. */

export type LinkInput = { category: string; title: string; url: string; description?: string | null };

const like = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

/** Only http(s) URLs; anything else (javascript:, data:, file:…) is refused. */
export function safeHttpUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new ActionError("Enter a full web address, like https://example.com.");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new ActionError("Only http and https links are allowed.");
  if (!u.hostname) throw new ActionError("Enter a full web address, like https://example.com.");
  return u.href;
}

export async function listLinks(actor: Actor, f: { q?: string; category?: string } = {}) {
  const q = f.q?.trim();
  return db
    .select({
      id: links.id,
      category: links.category,
      title: links.title,
      url: links.url,
      description: links.description,
      createdAt: links.createdAt,
      createdBy: links.createdBy,
      createdByName: sql<string | null>`trim(${users.firstName} || ' ' || ${users.lastName})`,
    })
    .from(links)
    .leftJoin(users, eq(users.id, links.createdBy))
    .where(
      and(
        eq(links.workspaceId, actor.workspaceId),
        isNull(links.deletedAt),
        f.category ? eq(links.category, f.category) : undefined,
        q ? or(ilike(links.title, like(q)), ilike(links.url, like(q)), ilike(links.description, like(q))) : undefined,
      ),
    )
    .orderBy(asc(sql`lower(${links.category})`), asc(sql`lower(${links.title})`), desc(links.createdAt))
    .limit(1000);
}

export type LinkRow = Awaited<ReturnType<typeof listLinks>>[number];

export async function linkCategories(actor: Actor) {
  return db
    .select({ name: links.category, count: sql<number>`count(*)::int` })
    .from(links)
    .where(and(eq(links.workspaceId, actor.workspaceId), isNull(links.deletedAt)))
    .groupBy(links.category)
    .orderBy(asc(sql`lower(${links.category})`));
}

function clean(input: LinkInput) {
  const title = input.title.trim();
  if (!title) throw new ActionError("Give the link a title.");
  return {
    title,
    url: safeHttpUrl(input.url),
    category: input.category.trim() || "General",
    description: input.description?.trim() || null,
  };
}

async function getLink(actor: Actor, id: string) {
  const [l] = await db
    .select({ id: links.id })
    .from(links)
    .where(and(eq(links.id, id), eq(links.workspaceId, actor.workspaceId), isNull(links.deletedAt)));
  if (!l) throw new ActionError("Link not found.", "not_found");
  return l;
}

export async function createLink(actor: Actor, input: LinkInput) {
  if (!can(actor, "links.add")) throw new ActionError("You can't add links.", "forbidden");
  const [l] = await db
    .insert(links)
    .values({ workspaceId: actor.workspaceId, createdBy: actor.userId, ...clean(input) })
    .returning({ id: links.id });
  return l.id;
}

export async function updateLink(actor: Actor, id: string, input: LinkInput) {
  if (!can(actor, "links.edit")) throw new ActionError("You can't edit links.", "forbidden");
  const l = await getLink(actor, id);
  await db.update(links).set(clean(input)).where(eq(links.id, l.id));
}

export async function deleteLink(actor: Actor, id: string) {
  if (!can(actor, "links.delete")) throw new ActionError("You can't delete links.", "forbidden");
  const l = await getLink(actor, id);
  await db.update(links).set({ deletedAt: new Date() }).where(eq(links.id, l.id));
}

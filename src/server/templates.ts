import { and, asc, desc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { categories, checklistItems, taskSeries, taskTemplates, tasks, users } from "@/db/schema";
import { can } from "@/lib/permissions";
import type { Priority, RepeatRule } from "@/lib/types";
import { ActionError, type Actor } from "./actor";
import { canViewTask } from "./tasks";

/** Task templates: the team's own reusable task outlines (title, checklist, repeat rule…). */

export type TemplateInput = {
  title: string;
  description?: string | null;
  priority: Priority;
  categoryId?: string | null;
  checklist: string[];
  repeat?: RepeatRule | null;
};

const like = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

function requireView(actor: Actor) {
  if (!can(actor, "template.view")) throw new ActionError("You can't see task templates.", "forbidden");
}

export async function listTemplates(actor: Actor, f: { q?: string; createdBy?: string; categoryId?: string } = {}) {
  requireView(actor);
  const q = f.q?.trim();
  return db
    .select({
      id: taskTemplates.id,
      title: taskTemplates.title,
      description: taskTemplates.description,
      priority: taskTemplates.priority,
      categoryId: taskTemplates.categoryId,
      categoryName: categories.name,
      categoryColor: categories.color,
      checklist: taskTemplates.checklist,
      repeat: taskTemplates.repeat,
      createdBy: taskTemplates.createdBy,
      createdByName: sql<string | null>`trim(${users.firstName} || ' ' || ${users.lastName})`,
      createdByAvatar: users.avatarUrl,
      createdAt: taskTemplates.createdAt,
    })
    .from(taskTemplates)
    .leftJoin(categories, and(eq(categories.id, taskTemplates.categoryId), isNull(categories.deletedAt)))
    .leftJoin(users, eq(users.id, taskTemplates.createdBy))
    .where(
      and(
        eq(taskTemplates.workspaceId, actor.workspaceId),
        isNull(taskTemplates.deletedAt),
        f.createdBy ? eq(taskTemplates.createdBy, f.createdBy) : undefined,
        f.categoryId ? eq(taskTemplates.categoryId, f.categoryId) : undefined,
        q ? or(ilike(taskTemplates.title, like(q)), ilike(taskTemplates.description, like(q))) : undefined,
      ),
    )
    .orderBy(asc(sql`lower(${taskTemplates.title})`), desc(taskTemplates.createdAt))
    .limit(1000);
}

export type TemplateRow = Awaited<ReturnType<typeof listTemplates>>[number];

/** People who have created at least one template (for the "Created by" filter). */
export async function templateCreators(actor: Actor) {
  requireView(actor);
  return db
    .selectDistinct({ id: users.id, firstName: users.firstName, lastName: users.lastName })
    .from(taskTemplates)
    .innerJoin(users, eq(users.id, taskTemplates.createdBy))
    .where(and(eq(taskTemplates.workspaceId, actor.workspaceId), isNull(taskTemplates.deletedAt)))
    .orderBy(asc(users.firstName), asc(users.lastName));
}

async function checkCategory(actor: Actor, categoryId: string | null | undefined) {
  if (!categoryId) return null;
  const [c] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.workspaceId, actor.workspaceId), isNull(categories.deletedAt)));
  if (!c) throw new ActionError("Unknown category.");
  return c.id;
}

async function clean(actor: Actor, input: TemplateInput) {
  const title = input.title.trim();
  if (!title) throw new ActionError("Give the template a title.");
  return {
    title,
    description: input.description?.trim() || null,
    priority: input.priority,
    categoryId: await checkCategory(actor, input.categoryId),
    checklist: input.checklist.map((s) => s.trim()).filter(Boolean),
    repeat: input.repeat ?? null,
  };
}

async function getTemplate(actor: Actor, id: string) {
  const [t] = await db
    .select({ id: taskTemplates.id })
    .from(taskTemplates)
    .where(and(eq(taskTemplates.id, id), eq(taskTemplates.workspaceId, actor.workspaceId), isNull(taskTemplates.deletedAt)));
  if (!t) throw new ActionError("Template not found.", "not_found");
  return t;
}

export async function createTemplate(actor: Actor, input: TemplateInput) {
  if (!can(actor, "template.create")) throw new ActionError("You can't create templates.", "forbidden");
  const [t] = await db
    .insert(taskTemplates)
    .values({ workspaceId: actor.workspaceId, createdBy: actor.userId, ...(await clean(actor, input)) })
    .returning({ id: taskTemplates.id });
  return t.id;
}

export async function updateTemplate(actor: Actor, id: string, input: TemplateInput) {
  if (!can(actor, "template.edit")) throw new ActionError("You can't edit templates.", "forbidden");
  const t = await getTemplate(actor, id);
  await db.update(taskTemplates).set(await clean(actor, input)).where(eq(taskTemplates.id, t.id));
}

export async function deleteTemplate(actor: Actor, id: string) {
  if (!can(actor, "template.delete")) throw new ActionError("You can't delete templates.", "forbidden");
  const t = await getTemplate(actor, id);
  await db.update(taskTemplates).set({ deletedAt: new Date() }).where(eq(taskTemplates.id, t.id));
}

/**
 * Save an existing task as a template: its title, description, priority, category,
 * checklist items and, if it repeats, its repeat rule. People, dates and attachments are not copied.
 */
export async function createTemplateFromTask(actor: Actor, taskId: string) {
  if (!can(actor, "template.create")) throw new ActionError("You can't create templates.", "forbidden");
  const [t] = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.workspaceId, actor.workspaceId)));
  if (!t) throw new ActionError("Task not found.", "not_found");
  if (!(await canViewTask(db, actor, t))) throw new ActionError("You can't see this task.", "forbidden");
  const items = await db
    .select({ text: checklistItems.text })
    .from(checklistItems)
    .where(eq(checklistItems.taskId, t.id))
    .orderBy(asc(checklistItems.sortOrder));
  const [series] = t.seriesId
    ? await db.select({ rule: taskSeries.rule }).from(taskSeries).where(eq(taskSeries.id, t.seriesId))
    : [];
  const [created] = await db
    .insert(taskTemplates)
    .values({
      workspaceId: actor.workspaceId,
      createdBy: actor.userId,
      title: t.title,
      description: t.description,
      priority: t.priority,
      categoryId: t.categoryId,
      checklist: items.map((i) => i.text),
      repeat: series?.rule ?? null,
    })
    .returning({ id: taskTemplates.id });
  return created.id;
}

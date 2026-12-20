import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { DateTime } from "luxon";
import { db } from "@/db";
import {
  categories,
  checklistItems,
  groupMembers,
  groups,
  holidays,
  memberships,
  tags,
  taskAttachments,
  taskReminders,
  taskSeries,
  taskTags,
  taskUpdates,
  taskWatchers,
  tasks,
  users,
  workspaces,
} from "@/db/schema";
import { can, canDeleteTask, canEditTask, scopeOf, taskInScope } from "@/lib/permissions";
import { nextOccurrence, ruleFrequency, type OffDays } from "@/lib/recurrence";
import { rangeFor, type RangePreset, zonedToUtc } from "@/lib/time";
import type {
  AttachmentInput,
  Frequency,
  NotifyEvent,
  Priority,
  ReminderInput,
  RepeatRule,
  SeriesTemplate,
  TaskStatus,
  WorkspaceSettings,
} from "@/lib/types";
import { ActionError, type Actor } from "./actor";
import { emitTaskEvent, type Q, type TaskLite } from "./notify";

// ------------------------------------------------------------------ helpers

export async function loadOffDays(q: Q, workspaceId: string): Promise<OffDays> {
  const [ws] = await q.select({ offs: workspaces.weeklyOffs }).from(workspaces).where(eq(workspaces.id, workspaceId));
  const hol = await q.select({ date: holidays.date }).from(holidays).where(eq(holidays.workspaceId, workspaceId));
  return { weeklyOffs: ws?.offs ?? [], holidays: new Set(hol.map((h) => h.date)) };
}

async function nextSeq(q: Q, workspaceId: string): Promise<number> {
  const [r] = await q
    .update(workspaces)
    .set({ taskSeq: sql`${workspaces.taskSeq} + 1` })
    .where(eq(workspaces.id, workspaceId))
    .returning({ seq: workspaces.taskSeq });
  return r.seq;
}

export function reminderFireAt(dueAt: Date, r: ReminderInput): Date {
  const mult = r.unit === "minutes" ? 60e3 : r.unit === "hours" ? 3600e3 : 864e5;
  const delta = r.amount * mult * (r.direction === "after" ? 1 : -1);
  return new Date(dueAt.getTime() + delta);
}

async function activeMemberIds(q: Q, workspaceId: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await q
    .select({ id: memberships.userId })
    .from(memberships)
    .where(
      and(
        eq(memberships.workspaceId, workspaceId),
        inArray(memberships.userId, ids),
        isNull(memberships.deletedAt),
        eq(memberships.status, "active"),
      ),
    );
  return new Set(rows.map((r) => r.id));
}

const lite = (t: typeof tasks.$inferSelect): TaskLite => ({
  id: t.id,
  workspaceId: t.workspaceId,
  seqNo: t.seqNo,
  title: t.title,
  assignerId: t.assignerId,
  assigneeId: t.assigneeId,
  frequency: t.frequency,
  status: t.status,
  dueAt: t.dueAt,
  priority: t.priority,
});

/**
 * Insert one task (a one-off task or one occurrence of a series) with its watchers, tags,
 * checklist, reminders and attachments, and log its creation. Used by the app and the worker.
 */
export async function insertTaskFromTemplate(
  q: Q,
  workspaceId: string,
  tpl: SeriesTemplate,
  opts: { dueAt: Date; frequency: Frequency; seriesId?: string | null; occurrenceDate?: string | null; authorId: string },
) {
  const seqNo = await nextSeq(q, workspaceId);
  const [task] = await q
    .insert(tasks)
    .values({
      workspaceId,
      seqNo,
      title: tpl.title,
      description: tpl.description,
      priority: tpl.priority,
      frequency: opts.frequency,
      categoryId: tpl.categoryId,
      assignerId: tpl.assignerId,
      assigneeId: tpl.assigneeId,
      groupId: tpl.groupId,
      parentTaskId: tpl.parentTaskId,
      seriesId: opts.seriesId ?? null,
      occurrenceDate: opts.occurrenceDate ?? null,
      dueAt: opts.dueAt,
    })
    .returning();
  const watchers = [...new Set(tpl.watcherIds)].filter((w) => w !== tpl.assigneeId);
  if (watchers.length) await q.insert(taskWatchers).values(watchers.map((userId) => ({ taskId: task.id, userId })));
  if (tpl.tagIds.length) await q.insert(taskTags).values([...new Set(tpl.tagIds)].map((tagId) => ({ taskId: task.id, tagId })));
  const items = tpl.checklist.map((s) => s.trim()).filter(Boolean);
  if (items.length)
    await q.insert(checklistItems).values(items.map((text, i) => ({ taskId: task.id, text, sortOrder: i })));
  if (tpl.reminders.length)
    await q.insert(taskReminders).values(
      tpl.reminders.map((r) => ({
        taskId: task.id,
        channel: r.channel,
        amount: r.amount,
        unit: r.unit,
        direction: r.direction,
        fireAt: reminderFireAt(opts.dueAt, r),
      })),
    );
  if (tpl.attachments.length)
    await q.insert(taskAttachments).values(
      tpl.attachments.map((a) => ({
        taskId: task.id,
        kind: a.kind,
        name: a.name,
        url: a.url ?? null,
        storageKey: a.storageKey ?? null,
        mime: a.mime ?? null,
        size: a.size ?? null,
        createdBy: opts.authorId,
      })),
    );
  await q.insert(taskUpdates).values({
    workspaceId,
    taskId: task.id,
    authorId: opts.authorId,
    kind: "created",
    statusTo: "pending",
  });
  return task;
}

// ------------------------------------------------------------------ create

export type TaskInput = {
  title: string;
  description?: string | null;
  assigneeIds: string[];
  dueDate: string; // YYYY-MM-DD (start date when repeating)
  dueTime: string; // HH:MM
  priority: Priority;
  categoryId?: string | null;
  watcherIds?: string[];
  tagIds?: string[];
  checklist?: string[];
  reminders?: ReminderInput[];
  repeat?: RepeatRule | null;
  endDate?: string | null;
  groupId?: string | null;
  parentTaskId?: string | null;
  attachments?: AttachmentInput[];
};

async function checkRefs(q: Q, actor: Actor, input: Partial<TaskInput>) {
  const ws = actor.workspaceId;
  if (input.categoryId) {
    const [c] = await q
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, input.categoryId), eq(categories.workspaceId, ws)));
    if (!c) throw new ActionError("Unknown category.");
  }
  if (input.tagIds?.length) {
    const rows = await q
      .select({ id: tags.id })
      .from(tags)
      .where(and(inArray(tags.id, input.tagIds), eq(tags.workspaceId, ws)));
    if (rows.length !== new Set(input.tagIds).size) throw new ActionError("Unknown tag.");
  }
  if (input.watcherIds?.length) {
    const ok = await activeMemberIds(q, ws, input.watcherIds);
    if (ok.size !== new Set(input.watcherIds).size) throw new ActionError("Someone in the loop is not an active member.");
  }
  if (input.groupId) {
    const [g] = await q
      .select({ id: groups.id, isPublic: groups.isPublic })
      .from(groups)
      .where(and(eq(groups.id, input.groupId), eq(groups.workspaceId, ws), isNull(groups.deletedAt)));
    if (!g) throw new ActionError("Unknown group.");
    if (!can(actor, "customize.group_task")) throw new ActionError("You can't create group tasks.", "forbidden");
    if (actor.role !== "admin" && !g.isPublic) {
      const [m] = await q
        .select({ u: groupMembers.userId })
        .from(groupMembers)
        .where(and(eq(groupMembers.groupId, g.id), eq(groupMembers.userId, actor.userId)));
      if (!m) throw new ActionError("You are not in that group.", "forbidden");
    }
  }
}

/** opts.silent: don't notify anyone (used by bulk imports, which would otherwise send one message per row). */
export async function createTasks(actor: Actor, input: TaskInput, opts: { silent?: boolean } = {}) {
  if (!can(actor, "task.create")) throw new ActionError("You don't have permission to create tasks.", "forbidden");
  if (!input.title.trim()) throw new ActionError("Give the task a title.");
  if (!input.assigneeIds.length) throw new ActionError("Choose who the task is for.");
  if (input.parentTaskId && !can(actor, "customize.subtask"))
    throw new ActionError("You can't create sub tasks.", "forbidden");
  if (input.repeat && input.endDate && input.endDate < input.dueDate)
    throw new ActionError("The repeat end date is before the start date.");

  return db.transaction(async (tx) => {
    await checkRefs(tx, actor, input);
    const assignees = await activeMemberIds(tx, actor.workspaceId, input.assigneeIds);
    if (assignees.size !== new Set(input.assigneeIds).size) throw new ActionError("Someone you assigned is not an active member.");
    if (input.parentTaskId) {
      const [p] = await tx
        .select({ id: tasks.id })
        .from(tasks)
        .where(and(eq(tasks.id, input.parentTaskId), eq(tasks.workspaceId, actor.workspaceId)));
      if (!p) throw new ActionError("Parent task not found.");
    }
    const created: (typeof tasks.$inferSelect)[] = [];
    const frequency = ruleFrequency(input.repeat);
    const off = input.repeat ? await loadOffDays(tx, actor.workspaceId) : null;

    for (const assigneeId of assignees) {
      const tpl: SeriesTemplate = {
        title: input.title.trim(),
        description: input.description?.trim() || null,
        priority: input.priority,
        categoryId: input.categoryId ?? null,
        assignerId: actor.userId,
        assigneeId,
        watcherIds: input.watcherIds ?? [],
        tagIds: input.tagIds ?? [],
        checklist: input.checklist ?? [],
        reminders: input.reminders ?? [],
        groupId: input.groupId ?? null,
        parentTaskId: input.parentTaskId ?? null,
        attachments: input.attachments ?? [],
      };
      if (input.repeat) {
        const first = nextOccurrence(input.repeat, input.dueDate, input.endDate ?? null, input.dueDate, off!);
        if (!first) throw new ActionError("That repeat rule never happens between the start and end dates.");
        const [series] = await tx
          .insert(taskSeries)
          .values({
            workspaceId: actor.workspaceId,
            frequency,
            rule: input.repeat,
            startDate: input.dueDate,
            endDate: input.endDate ?? null,
            dueTime: input.dueTime,
            template: tpl,
            lastGeneratedDate: first,
            createdBy: actor.userId,
          })
          .returning();
        created.push(
          await insertTaskFromTemplate(tx, actor.workspaceId, tpl, {
            dueAt: zonedToUtc(first, input.dueTime, actor.timezone),
            frequency,
            seriesId: series.id,
            occurrenceDate: first,
            authorId: actor.userId,
          }),
        );
      } else {
        created.push(
          await insertTaskFromTemplate(tx, actor.workspaceId, tpl, {
            dueAt: zonedToUtc(input.dueDate, input.dueTime, actor.timezone),
            frequency: "once",
            authorId: actor.userId,
          }),
        );
      }
    }
    if (!opts.silent)
      for (const t of created)
        await emitTaskEvent(tx, {
          settings: actor.settings,
          event: "task_created",
          task: lite(t),
          actorId: actor.userId,
          files: { taskFiles: true },
        });
    return created;
  });
}

// ------------------------------------------------------------------ read access

async function getTaskOrThrow(q: Q, actor: Actor, taskId: string) {
  const [t] = await q
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.workspaceId, actor.workspaceId)));
  if (!t) throw new ActionError("Task not found.", "not_found");
  return t;
}

export async function canViewTask(q: Q, actor: Actor, t: typeof tasks.$inferSelect): Promise<boolean> {
  if (t.assigneeId === actor.userId || t.assignerId === actor.userId) return true;
  if (taskInScope(actor, scopeOf(actor, "task.view_all"), t)) return true;
  const [w] = await q
    .select({ u: taskWatchers.userId })
    .from(taskWatchers)
    .where(and(eq(taskWatchers.taskId, t.id), eq(taskWatchers.userId, actor.userId)));
  if (w) return true;
  if (t.groupId) {
    const [g] = await q
      .select({ isPublic: groups.isPublic, deletedAt: groups.deletedAt })
      .from(groups)
      .where(eq(groups.id, t.groupId));
    if (!g || g.deletedAt) return false;
    if (g.isPublic) return true;
    const [m] = await q
      .select({ u: groupMembers.userId })
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, t.groupId), eq(groupMembers.userId, actor.userId)));
    if (m) return true;
  }
  return false;
}

/**
 * Whether `actor` may open an uploaded file. A file attached to a task opens only for people who
 * can see that task (or, when the same file is on several tasks, one of them). Other files in the
 * workspace, such as profile photos, group pictures and uploads not saved to anything yet, open for
 * every member: their names are random and only shown to people meant to see them.
 */
export async function canOpenFile(actor: Actor, storageKey: string): Promise<boolean> {
  if (!storageKey.startsWith(`${actor.workspaceId}/`)) return false;
  const onTasks = await db
    .select({ task: tasks })
    .from(taskAttachments)
    .innerJoin(tasks, eq(tasks.id, taskAttachments.taskId))
    .where(and(eq(taskAttachments.storageKey, storageKey), eq(tasks.workspaceId, actor.workspaceId)));
  if (!onTasks.length) return true;
  for (const { task } of onTasks) if (await canViewTask(db, actor, task)) return true;
  return false;
}

const isParticipant = (actor: Actor, t: { assigneeId: string; assignerId: string }) =>
  t.assigneeId === actor.userId || t.assignerId === actor.userId;

// ------------------------------------------------------------------ edit

export type TaskPatch = Partial<{
  title: string;
  description: string | null;
  assigneeId: string;
  dueDate: string;
  dueTime: string;
  priority: Priority;
  categoryId: string | null;
  watcherIds: string[];
  tagIds: string[];
  groupId: string | null;
  reminders: ReminderInput[];
}> & { applyToSeries?: boolean };

export async function updateTask(actor: Actor, taskId: string, patch: TaskPatch) {
  return db.transaction(async (tx) => {
    const t = await getTaskOrThrow(tx, actor, taskId);
    if (t.deletedAt) throw new ActionError("This task is deleted. Restore it first.");
    if (!canEditTask(actor, t)) throw new ActionError("You can't edit this task.", "forbidden");
    // only validate references that actually change (e.g. editing a group task you can't create)
    await checkRefs(tx, actor, { ...patch, groupId: patch.groupId === t.groupId ? undefined : patch.groupId });
    const changed: string[] = [];
    const set: Partial<typeof tasks.$inferInsert> = { updatedAt: new Date() };

    if (patch.title !== undefined && patch.title.trim() !== t.title) {
      if (!patch.title.trim()) throw new ActionError("Give the task a title.");
      set.title = patch.title.trim();
      changed.push("title");
    }
    if (patch.description !== undefined && (patch.description?.trim() || null) !== t.description) {
      set.description = patch.description?.trim() || null;
      changed.push("description");
    }
    if (patch.priority && patch.priority !== t.priority) {
      set.priority = patch.priority;
      changed.push("priority");
    }
    if (patch.categoryId !== undefined && patch.categoryId !== t.categoryId) {
      set.categoryId = patch.categoryId;
      changed.push("category");
    }
    if (patch.groupId !== undefined && patch.groupId !== t.groupId) {
      set.groupId = patch.groupId;
      changed.push("group");
    }
    let reassigned = false;
    if (patch.assigneeId && patch.assigneeId !== t.assigneeId) {
      const ok = await activeMemberIds(tx, actor.workspaceId, [patch.assigneeId]);
      if (!ok.size) throw new ActionError("That person is not an active member.");
      set.assigneeId = patch.assigneeId;
      reassigned = true;
      changed.push("assignee");
    }
    if (patch.dueDate || patch.dueTime) {
      const cur = DateTime.fromJSDate(t.dueAt).setZone(actor.timezone);
      const due = zonedToUtc(patch.dueDate ?? cur.toISODate()!, patch.dueTime ?? cur.toFormat("HH:mm"), actor.timezone);
      if (due.getTime() !== t.dueAt.getTime()) {
        set.dueAt = due;
        changed.push("due date");
      }
    }
    const [updated] = await tx.update(tasks).set(set).where(eq(tasks.id, t.id)).returning();

    if (patch.watcherIds) {
      await tx.delete(taskWatchers).where(eq(taskWatchers.taskId, t.id));
      const w = [...new Set(patch.watcherIds)].filter((x) => x !== updated.assigneeId);
      if (w.length) await tx.insert(taskWatchers).values(w.map((userId) => ({ taskId: t.id, userId })));
      changed.push("in loop");
    }
    if (patch.tagIds) {
      await tx.delete(taskTags).where(eq(taskTags.taskId, t.id));
      const tg = [...new Set(patch.tagIds)];
      if (tg.length) await tx.insert(taskTags).values(tg.map((tagId) => ({ taskId: t.id, tagId })));
      changed.push("tags");
    }
    if (patch.reminders) {
      await tx.delete(taskReminders).where(and(eq(taskReminders.taskId, t.id), isNull(taskReminders.sentAt)));
      if (patch.reminders.length)
        await tx.insert(taskReminders).values(
          patch.reminders.map((r) => ({ taskId: t.id, ...r, fireAt: reminderFireAt(updated.dueAt, r) })),
        );
      changed.push("reminders");
    } else if (set.dueAt) {
      // keep unsent reminders aligned with the new due time
      const pending = await tx
        .select()
        .from(taskReminders)
        .where(and(eq(taskReminders.taskId, t.id), isNull(taskReminders.sentAt)));
      for (const r of pending)
        await tx
          .update(taskReminders)
          .set({ fireAt: reminderFireAt(updated.dueAt, { ...r, direction: r.direction as "before" | "after" }) })
          .where(eq(taskReminders.id, r.id));
    }

    if (patch.applyToSeries && t.seriesId) {
      const [s] = await tx.select().from(taskSeries).where(eq(taskSeries.id, t.seriesId));
      if (s) {
        const tpl: SeriesTemplate = {
          ...s.template,
          title: updated.title,
          description: updated.description,
          priority: updated.priority,
          categoryId: updated.categoryId,
          assigneeId: updated.assigneeId,
          groupId: updated.groupId,
          ...(patch.watcherIds ? { watcherIds: patch.watcherIds } : {}),
          ...(patch.tagIds ? { tagIds: patch.tagIds } : {}),
          ...(patch.reminders ? { reminders: patch.reminders } : {}),
        };
        await tx
          .update(taskSeries)
          .set({ template: tpl, ...(patch.dueTime ? { dueTime: patch.dueTime } : {}) })
          .where(eq(taskSeries.id, s.id));
      }
    }

    if (!changed.length) return updated;
    await tx.insert(taskUpdates).values({
      workspaceId: actor.workspaceId,
      taskId: t.id,
      authorId: actor.userId,
      kind: reassigned ? "reassigned" : "edited",
      meta: { changed, ...(reassigned ? { from: t.assigneeId, to: updated.assigneeId } : {}) },
    });
    await emitTaskEvent(tx, {
      settings: actor.settings,
      event: "task_edited",
      task: lite(updated),
      actorId: actor.userId,
      comment: `changed ${changed.join(", ")}`,
      extraUserIds: reassigned ? [t.assigneeId] : [],
    });
    return updated;
  });
}

// ------------------------------------------------------------------ status, comments

export type UpdateExtras = {
  comment?: string | null;
  mentionIds?: string[];
  attachments?: AttachmentInput[];
};

export function missingForCompletion(settings: WorkspaceSettings, extras: UpdateExtras): string | null {
  const att = extras.attachments ?? [];
  if (settings.remarksRequired && !extras.comment?.trim()) return "Add a remark before completing this task.";
  if (settings.attachmentRequired && !att.some((a) => a.kind === "file" || a.kind === "voice"))
    return "Attach a file before completing this task.";
  if (settings.imageRequired && !att.some((a) => a.kind === "image")) return "Add a photo before completing this task.";
  return null;
}

async function saveUpdate(
  q: Q,
  actor: Actor,
  taskId: string,
  values: Partial<typeof taskUpdates.$inferInsert> & { kind: (typeof taskUpdates.$inferInsert)["kind"] },
  extras: UpdateExtras,
) {
  const [u] = await q
    .insert(taskUpdates)
    .values({
      workspaceId: actor.workspaceId,
      taskId,
      authorId: actor.userId,
      comment: extras.comment?.trim() || null,
      mentions: extras.mentionIds ?? [],
      ...values,
    })
    .returning();
  if (extras.attachments?.length)
    await q.insert(taskAttachments).values(
      extras.attachments.map((a) => ({
        taskId,
        updateId: u.id,
        kind: a.kind,
        name: a.name,
        url: a.url ?? null,
        storageKey: a.storageKey ?? null,
        mime: a.mime ?? null,
        size: a.size ?? null,
        createdBy: actor.userId,
      })),
    );
  return u;
}

export async function changeStatus(actor: Actor, taskId: string, to: TaskStatus, extras: UpdateExtras = {}) {
  return db.transaction(async (tx) => {
    const t = await getTaskOrThrow(tx, actor, taskId);
    if (t.deletedAt) throw new ActionError("This task is deleted.");
    if (!isParticipant(actor, t) && !canEditTask(actor, t))
      throw new ActionError("You can't update this task.", "forbidden");
    if (t.status === to) return t;
    if (to === "completed") {
      const missing = missingForCompletion(actor.settings, extras);
      if (missing) throw new ActionError(missing);
    }
    const now = new Date();
    const reopening = t.status === "completed";
    const [updated] = await tx
      .update(tasks)
      .set({
        status: to,
        updatedAt: now,
        startedAt: to === "in_progress" && !t.startedAt ? now : t.startedAt,
        completedAt: to === "completed" ? now : null,
      })
      .where(eq(tasks.id, t.id))
      .returning();
    const u = await saveUpdate(
      tx,
      actor,
      t.id,
      { kind: reopening ? "reopened" : "status", statusFrom: t.status, statusTo: to },
      extras,
    );
    const event: NotifyEvent = reopening
      ? "task_reopened"
      : to === "completed"
        ? "task_completed"
        : to === "in_progress"
          ? "task_in_progress"
          : "task_edited";
    await emitTaskEvent(tx, {
      settings: actor.settings,
      event,
      task: lite(updated),
      actorId: actor.userId,
      comment: extras.comment,
      mentionIds: extras.mentionIds,
      files: extras.attachments?.length ? { updateId: u.id } : undefined,
    });
    return updated;
  });
}

export async function addComment(actor: Actor, taskId: string, extras: UpdateExtras) {
  if (!extras.comment?.trim() && !extras.attachments?.length) throw new ActionError("Write a comment or attach something.");
  return db.transaction(async (tx) => {
    const t = await getTaskOrThrow(tx, actor, taskId);
    if (!(await canViewTask(tx, actor, t))) throw new ActionError("You can't see this task.", "forbidden");
    const u = await saveUpdate(tx, actor, t.id, { kind: "comment" }, extras);
    await emitTaskEvent(tx, {
      settings: actor.settings,
      event: "task_comment",
      task: lite(t),
      actorId: actor.userId,
      comment: extras.comment,
      mentionIds: extras.mentionIds,
      files: extras.attachments?.length ? { updateId: u.id } : undefined,
    });
    return u;
  });
}

// ------------------------------------------------------------------ delete / restore / series

export async function softDeleteTasks(actor: Actor, ids: string[], opts: { stopRepeating?: boolean } = {}) {
  if (ids.length > 1 && !can(actor, "customize.bulk_delete"))
    throw new ActionError("You can't delete tasks in bulk.", "forbidden");
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(tasks)
      .where(and(inArray(tasks.id, ids), eq(tasks.workspaceId, actor.workspaceId), isNull(tasks.deletedAt)));
    for (const t of rows) if (!canDeleteTask(actor, t)) throw new ActionError(`You can't delete T-${t.seqNo}.`, "forbidden");
    if (!rows.length) return 0;
    await tx
      .update(tasks)
      .set({ deletedAt: new Date(), deletedBy: actor.userId, updatedAt: new Date() })
      .where(inArray(tasks.id, rows.map((r) => r.id)));
    await tx
      .insert(taskUpdates)
      .values(rows.map((t) => ({ workspaceId: actor.workspaceId, taskId: t.id, authorId: actor.userId, kind: "deleted" as const })));
    if (opts.stopRepeating) {
      const series = [...new Set(rows.map((r) => r.seriesId).filter(Boolean))] as string[];
      if (series.length) await tx.update(taskSeries).set({ active: false }).where(inArray(taskSeries.id, series));
    }
    return rows.length;
  });
}

export async function restoreTasks(actor: Actor, ids: string[]) {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(tasks)
      .where(and(inArray(tasks.id, ids), eq(tasks.workspaceId, actor.workspaceId), isNotNull(tasks.deletedAt)));
    for (const t of rows) if (!canDeleteTask(actor, t)) throw new ActionError(`You can't restore T-${t.seqNo}.`, "forbidden");
    if (!rows.length) return 0;
    await tx
      .update(tasks)
      .set({ deletedAt: null, deletedBy: null, updatedAt: new Date() })
      .where(inArray(tasks.id, rows.map((r) => r.id)));
    await tx
      .insert(taskUpdates)
      .values(rows.map((t) => ({ workspaceId: actor.workspaceId, taskId: t.id, authorId: actor.userId, kind: "restored" as const })));
    return rows.length;
  });
}

export async function stopSeries(actor: Actor, taskId: string) {
  const t = await getTaskOrThrow(db, actor, taskId);
  if (!t.seriesId) throw new ActionError("This task does not repeat.");
  if (!canEditTask(actor, t)) throw new ActionError("You can't change this task.", "forbidden");
  await db.update(taskSeries).set({ active: false }).where(eq(taskSeries.id, t.seriesId));
}

// ------------------------------------------------------------------ checklist

async function checklistTask(q: Q, actor: Actor, taskId: string) {
  const t = await getTaskOrThrow(q, actor, taskId);
  if (!isParticipant(actor, t) && !canEditTask(actor, t)) throw new ActionError("You can't change this checklist.", "forbidden");
  return t;
}

export async function setChecklistItem(actor: Actor, itemId: string, done: boolean) {
  const [item] = await db.select().from(checklistItems).where(eq(checklistItems.id, itemId));
  if (!item) throw new ActionError("Checklist item not found.", "not_found");
  await checklistTask(db, actor, item.taskId);
  await db
    .update(checklistItems)
    .set({ done, doneBy: done ? actor.userId : null, doneAt: done ? new Date() : null })
    .where(eq(checklistItems.id, itemId));
}

export async function addChecklistItems(actor: Actor, taskId: string, texts: string[]) {
  await checklistTask(db, actor, taskId);
  const [{ max }] = await db
    .select({ max: sql<number>`coalesce(max(${checklistItems.sortOrder}), -1)::int` })
    .from(checklistItems)
    .where(eq(checklistItems.taskId, taskId));
  const clean = texts.map((s) => s.trim()).filter(Boolean);
  if (clean.length)
    await db.insert(checklistItems).values(clean.map((text, i) => ({ taskId, text, sortOrder: max + 1 + i })));
}

export async function removeChecklistItem(actor: Actor, itemId: string) {
  const [item] = await db.select().from(checklistItems).where(eq(checklistItems.id, itemId));
  if (!item) return;
  await checklistTask(db, actor, item.taskId);
  await db.delete(checklistItems).where(eq(checklistItems.id, itemId));
}

// ------------------------------------------------------------------ queries

export const TASK_VIEWS = ["my", "delegated", "subscribed", "all", "deleted"] as const;
export type TaskView = (typeof TASK_VIEWS)[number];
export const STATUS_TABS = ["overdue", "pending", "in_progress", "completed"] as const;
export type StatusTab = (typeof STATUS_TABS)[number] | "all";

export type TaskFilters = {
  status?: StatusTab;
  range?: RangePreset;
  from?: string;
  to?: string;
  categoryIds?: string[];
  noCategory?: boolean;
  timing?: "in_time" | "delayed";
  assignerIds?: string[];
  assigneeIds?: string[];
  frequencies?: Frequency[];
  priorities?: Priority[];
  tagIds?: string[];
  q?: string;
  parentOnly?: boolean;
  sort?: "asc" | "desc";
  groupId?: string;
};

const assigneeU = alias(users, "assignee_u");
const assignerU = alias(users, "assigner_u");

/** Conditions for the overdue / pending / in-progress / completed split (they partition all tasks). */
export function statusCond(tab: StatusTab): SQL | undefined {
  const now = sql`now()`;
  switch (tab) {
    case "overdue":
      return and(ne(tasks.status, "completed"), lt(tasks.dueAt, now));
    case "pending":
      return and(eq(tasks.status, "pending"), gte(tasks.dueAt, now));
    case "in_progress":
      return and(eq(tasks.status, "in_progress"), gte(tasks.dueAt, now));
    case "completed":
      return eq(tasks.status, "completed");
    default:
      return undefined;
  }
}

/** Which tasks this actor may see in a broad list. */
export function visibilityCond(actor: Actor): SQL {
  const mine = or(
    eq(tasks.assigneeId, actor.userId),
    eq(tasks.assignerId, actor.userId),
    sql`exists (select 1 from task_watchers w where w.task_id = ${tasks.id} and w.user_id = ${actor.userId})`,
    sql`(${tasks.groupId} is not null and exists (
          select 1 from groups g left join group_members gm on gm.group_id = g.id and gm.user_id = ${actor.userId}
           where g.id = ${tasks.groupId} and g.deleted_at is null and (g.is_public or gm.user_id is not null)))`,
  )!;
  const scope = scopeOf(actor, "task.view_all");
  if (scope === "all") return sql`true`;
  if (scope === "team" && actor.teamIds.length) return or(mine, inArray(tasks.assigneeId, actor.teamIds))!;
  return mine;
}

function viewCond(actor: Actor, view: TaskView): SQL {
  switch (view) {
    case "my":
      return and(eq(tasks.assigneeId, actor.userId), isNull(tasks.deletedAt))!;
    case "delegated":
      return and(eq(tasks.assignerId, actor.userId), ne(tasks.assigneeId, actor.userId), isNull(tasks.deletedAt))!;
    case "subscribed":
      return and(
        sql`exists (select 1 from task_watchers w where w.task_id = ${tasks.id} and w.user_id = ${actor.userId})`,
        isNull(tasks.deletedAt),
      )!;
    case "all":
      return and(visibilityCond(actor), isNull(tasks.deletedAt))!;
    case "deleted": {
      const scope = scopeOf(actor, "task.delete");
      const base = isNotNull(tasks.deletedAt);
      if (scope === "all") return base;
      const mine = or(eq(tasks.assigneeId, actor.userId), eq(tasks.assignerId, actor.userId))!;
      if (scope === "team_assigned" && actor.teamIds.length)
        return and(base, or(mine, inArray(tasks.assigneeId, actor.teamIds)))!;
      return and(base, mine)!;
    }
  }
}

export function filterConds(actor: Actor, f: TaskFilters, opts: { dateColumn?: "due" | "deleted" } = {}): SQL[] {
  const conds: SQL[] = [eq(tasks.workspaceId, actor.workspaceId)];
  if (f.range && f.range !== "all") {
    const { from, to } = rangeFor(f.range, actor.timezone, { from: f.from, to: f.to });
    const col = opts.dateColumn === "deleted" ? tasks.deletedAt : tasks.dueAt;
    if (from) conds.push(gte(col, from));
    if (to) conds.push(lt(col, to));
  }
  if (f.categoryIds?.length && f.noCategory)
    conds.push(or(inArray(tasks.categoryId, f.categoryIds), isNull(tasks.categoryId))!);
  else if (f.categoryIds?.length) conds.push(inArray(tasks.categoryId, f.categoryIds));
  else if (f.noCategory) conds.push(isNull(tasks.categoryId));
  if (f.timing === "in_time") conds.push(and(eq(tasks.status, "completed"), sql`${tasks.completedAt} <= ${tasks.dueAt}`)!);
  if (f.timing === "delayed") conds.push(and(eq(tasks.status, "completed"), sql`${tasks.completedAt} > ${tasks.dueAt}`)!);
  if (f.assignerIds?.length) conds.push(inArray(tasks.assignerId, f.assignerIds));
  if (f.assigneeIds?.length) conds.push(inArray(tasks.assigneeId, f.assigneeIds));
  if (f.frequencies?.length) conds.push(inArray(tasks.frequency, f.frequencies));
  if (f.priorities?.length) conds.push(inArray(tasks.priority, f.priorities));
  if (f.tagIds?.length)
    conds.push(
      sql`exists (select 1 from task_tags tt where tt.task_id = ${tasks.id} and tt.tag_id in (${sql.join(
        f.tagIds.map((t) => sql`${t}`),
        sql`, `,
      )}))`,
    );
  if (f.groupId) conds.push(eq(tasks.groupId, f.groupId));
  if (f.parentOnly) conds.push(isNull(tasks.parentTaskId));
  if (f.q?.trim()) {
    const q = f.q.trim();
    const num = Number(q.replace(/^t-?/i, ""));
    conds.push(or(ilike(tasks.title, `%${q.replace(/[%_]/g, "\\$&")}%`), Number.isInteger(num) && num > 0 ? eq(tasks.seqNo, num) : undefined)!);
  }
  return conds;
}

export type TaskRow = Awaited<ReturnType<typeof listTasks>>["rows"][number];

export async function listTasks(actor: Actor, view: TaskView, f: TaskFilters, limit = 500) {
  const base = [...filterConds(actor, f, { dateColumn: view === "deleted" ? "deleted" : "due" }), viewCond(actor, view)];
  const sc = view === "deleted" ? undefined : statusCond(f.status ?? "all");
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
    .where(and(...base, sc))
    .orderBy(view === "deleted" ? desc(tasks.deletedAt) : f.sort === "desc" ? desc(tasks.dueAt) : asc(tasks.dueAt))
    .limit(limit);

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

export async function findTaskIdBySeq(actor: Actor, seqNo: number): Promise<string | null> {
  const [t] = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.workspaceId, actor.workspaceId), eq(tasks.seqNo, seqNo)));
  return t?.id ?? null;
}

export async function getTaskDetail(actor: Actor, taskId: string) {
  const t = await getTaskOrThrow(db, actor, taskId);
  if (!(await canViewTask(db, actor, t))) throw new ActionError("You can't see this task.", "forbidden");
  const [cat] = t.categoryId
    ? await db.select().from(categories).where(eq(categories.id, t.categoryId))
    : [null];
  const people = await db
    .select({ id: users.id, firstName: users.firstName, lastName: users.lastName, avatarUrl: users.avatarUrl })
    .from(users)
    .where(inArray(users.id, [t.assigneeId, t.assignerId]));
  const watchers = await db
    .select({ id: users.id, firstName: users.firstName, lastName: users.lastName, avatarUrl: users.avatarUrl })
    .from(taskWatchers)
    .innerJoin(users, eq(users.id, taskWatchers.userId))
    .where(eq(taskWatchers.taskId, t.id));
  const tagRows = await db
    .select({ id: tags.id, name: tags.name, color: tags.color })
    .from(taskTags)
    .innerJoin(tags, eq(tags.id, taskTags.tagId))
    .where(eq(taskTags.taskId, t.id));
  const checklist = await db
    .select()
    .from(checklistItems)
    .where(eq(checklistItems.taskId, t.id))
    .orderBy(asc(checklistItems.sortOrder));
  const attachments = await db
    .select()
    .from(taskAttachments)
    .where(eq(taskAttachments.taskId, t.id))
    .orderBy(asc(taskAttachments.createdAt));
  const reminders = await db.select().from(taskReminders).where(eq(taskReminders.taskId, t.id));
  const author = alias(users, "author");
  const updates = await db
    .select({
      id: taskUpdates.id,
      kind: taskUpdates.kind,
      statusFrom: taskUpdates.statusFrom,
      statusTo: taskUpdates.statusTo,
      comment: taskUpdates.comment,
      mentions: taskUpdates.mentions,
      meta: taskUpdates.meta,
      createdAt: taskUpdates.createdAt,
      authorId: taskUpdates.authorId,
      authorName: sql<string>`trim(${author.firstName} || ' ' || ${author.lastName})`,
      authorAvatar: author.avatarUrl,
    })
    .from(taskUpdates)
    .innerJoin(author, eq(author.id, taskUpdates.authorId))
    .where(eq(taskUpdates.taskId, t.id))
    .orderBy(desc(taskUpdates.createdAt));
  const subtasks = await db
    .select({ id: tasks.id, seqNo: tasks.seqNo, title: tasks.title, status: tasks.status, dueAt: tasks.dueAt })
    .from(tasks)
    .where(and(eq(tasks.parentTaskId, t.id), isNull(tasks.deletedAt)))
    .orderBy(asc(tasks.seqNo));
  const [parent] = t.parentTaskId
    ? await db
        .select({ id: tasks.id, seqNo: tasks.seqNo, title: tasks.title })
        .from(tasks)
        .where(eq(tasks.id, t.parentTaskId))
    : [null];
  const [series] = t.seriesId ? await db.select().from(taskSeries).where(eq(taskSeries.id, t.seriesId)) : [null];
  const byId = Object.fromEntries(people.map((p) => [p.id, p]));
  return {
    task: t,
    category: cat ?? null,
    assignee: byId[t.assigneeId],
    assigner: byId[t.assignerId],
    watchers,
    tags: tagRows,
    checklist,
    attachments,
    reminders,
    updates,
    subtasks,
    parent: parent ?? null,
    series: series ? { id: series.id, rule: series.rule, endDate: series.endDate, active: series.active } : null,
    permissions: {
      edit: canEditTask(actor, t),
      delete: canDeleteTask(actor, t),
      update: isParticipant(actor, t) || canEditTask(actor, t),
      subtask: can(actor, "customize.subtask"),
    },
  };
}

export type TaskDetail = Awaited<ReturnType<typeof getTaskDetail>>;

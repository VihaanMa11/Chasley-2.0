import { and, asc, between, eq, inArray, isNull, sql } from "drizzle-orm";
import { categories, groups, memberships, tags, taskSeries, tasks, users, workspaces } from "@/db/schema";
import { occurrencesBetween, type OffDays } from "@/lib/recurrence";
import { resolveSettings } from "@/lib/settings";
import { zonedToUtc } from "@/lib/time";
import type { SeriesTemplate } from "@/lib/types";
import { emitTaskEvent, type Q, type TaskLite } from "@/server/notify";
import { insertTaskFromTemplate, loadOffDays } from "@/server/tasks";
import { defaultLog, isUniqueViolation, safeError, type DB, type JobOptions } from "./common";
import { localClock, recurrenceWindow } from "./rules";

export type RecurrenceCounts = {
  created: number;
  duplicates: number;
  skipped: number;
  deactivated: number;
  capped: number;
  errors: number;
};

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
 * Make a stored template safe to insert today: the assignee must still be an active member
 * (null otherwise), and references that have since been removed are dropped.
 */
export async function sanitizeTemplate(q: Q, workspaceId: string, raw: SeriesTemplate): Promise<SeriesTemplate | null> {
  const tpl: SeriesTemplate = {
    ...raw,
    watcherIds: raw.watcherIds ?? [],
    tagIds: raw.tagIds ?? [],
    checklist: raw.checklist ?? [],
    reminders: raw.reminders ?? [],
    attachments: raw.attachments ?? [],
    categoryId: raw.categoryId ?? null,
    groupId: raw.groupId ?? null,
    parentTaskId: raw.parentTaskId ?? null,
    description: raw.description ?? null,
  };
  const people = [...new Set([tpl.assigneeId, ...tpl.watcherIds])];
  const active = new Set(
    (
      await q
        .select({ id: memberships.userId })
        .from(memberships)
        .where(
          and(
            eq(memberships.workspaceId, workspaceId),
            inArray(memberships.userId, people),
            isNull(memberships.deletedAt),
            eq(memberships.status, "active"),
          ),
        )
    ).map((r) => r.id),
  );
  if (!active.has(tpl.assigneeId)) return null;
  tpl.watcherIds = tpl.watcherIds.filter((id) => active.has(id));

  const [assigner] = await q.select({ id: users.id }).from(users).where(eq(users.id, tpl.assignerId));
  if (!assigner) tpl.assignerId = tpl.assigneeId;

  if (tpl.categoryId) {
    const [c] = await q
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, tpl.categoryId), eq(categories.workspaceId, workspaceId), isNull(categories.deletedAt)));
    if (!c) tpl.categoryId = null;
  }
  if (tpl.tagIds.length) {
    const ok = await q
      .select({ id: tags.id })
      .from(tags)
      .where(and(inArray(tags.id, tpl.tagIds), eq(tags.workspaceId, workspaceId), isNull(tags.deletedAt)));
    const keep = new Set(ok.map((r) => r.id));
    tpl.tagIds = tpl.tagIds.filter((id) => keep.has(id));
  }
  if (tpl.groupId) {
    const [g] = await q
      .select({ id: groups.id })
      .from(groups)
      .where(and(eq(groups.id, tpl.groupId), eq(groups.workspaceId, workspaceId), isNull(groups.deletedAt)));
    if (!g) tpl.groupId = null;
  }
  if (tpl.parentTaskId) {
    const [p] = await q
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.id, tpl.parentTaskId), eq(tasks.workspaceId, workspaceId), isNull(tasks.deletedAt)));
    if (!p) tpl.parentTaskId = null;
  }
  return tpl;
}

type SeriesResult = { created: number; duplicates: number; skipped: boolean; deactivated: boolean; capped: boolean };

async function processSeries(
  db: DB,
  seriesId: string,
  now: Date,
  offCache: Map<string, OffDays>,
  log: (line: string) => void,
): Promise<SeriesResult> {
  return db.transaction(async (tx) => {
    const none: SeriesResult = { created: 0, duplicates: 0, skipped: false, deactivated: false, capped: false };
    const [row] = await tx
      .select({ s: taskSeries, tz: workspaces.timezone, settings: workspaces.settings })
      .from(taskSeries)
      .innerJoin(workspaces, eq(workspaces.id, taskSeries.workspaceId))
      .where(eq(taskSeries.id, seriesId))
      .for("update", { of: taskSeries });
    if (!row || !row.s.active) return none;
    const s = row.s;
    const today = localClock(now, row.tz).date;
    const ended = !!s.endDate && s.endDate < today;
    const win = recurrenceWindow({ startDate: s.startDate, lastGeneratedDate: s.lastGeneratedDate, today });

    const created: (typeof tasks.$inferSelect)[] = [];
    let duplicates = 0;
    let skipped = false;
    if (win) {
      let off = offCache.get(s.workspaceId);
      if (!off) offCache.set(s.workspaceId, (off = await loadOffDays(tx, s.workspaceId)));
      const dates = occurrencesBetween(s.rule, s.startDate, s.endDate, win.from, win.to, off);
      if (dates.length) {
        const tpl = await sanitizeTemplate(tx, s.workspaceId, s.template);
        if (!tpl) {
          skipped = true;
          log(`recurrence: skipped series ${s.id}: assignee is no longer an active member`);
        } else {
          // dates that already have a task (e.g. created by the app, or a previous run)
          const existing = new Set(
            (
              await tx
                .select({ d: tasks.occurrenceDate })
                .from(tasks)
                .where(
                  and(
                    eq(tasks.seriesId, s.id),
                    eq(tasks.assigneeId, tpl.assigneeId),
                    between(tasks.occurrenceDate, dates[0], dates[dates.length - 1]),
                  ),
                )
            ).map((r) => r.d),
          );
          const dueTime = s.dueTime.slice(0, 5);
          for (const date of dates) {
            if (existing.has(date)) {
              duplicates++;
              continue;
            }
            try {
              // savepoint: a unique-index conflict only undoes this one occurrence
              const t = await tx.transaction((sp) =>
                insertTaskFromTemplate(sp, s.workspaceId, tpl, {
                  dueAt: zonedToUtc(date, dueTime, row.tz),
                  frequency: s.frequency,
                  seriesId: s.id,
                  occurrenceDate: date,
                  authorId: s.createdBy ?? tpl.assignerId,
                }),
              );
              created.push(t);
            } catch (e) {
              if (isUniqueViolation(e, "tasks_series_occ_uq")) duplicates++;
              else throw e;
            }
          }
        }
      }
    }

    if (created.length) {
      const settings = resolveSettings(row.settings);
      for (const t of created)
        await emitTaskEvent(tx, { settings, event: "task_created", task: lite(t), actorId: s.createdBy });
    }
    const lastGeneratedDate = !s.lastGeneratedDate || s.lastGeneratedDate < today ? today : s.lastGeneratedDate;
    await tx
      .update(taskSeries)
      .set({ lastGeneratedDate, ...(ended ? { active: false } : {}) })
      .where(eq(taskSeries.id, s.id));
    return { created: created.length, duplicates, skipped, deactivated: ended, capped: !!win?.capped };
  });
}

/**
 * Create the occurrences of every active repeating task for the dates in
 * (lastGeneratedDate, today], today being the date in the workspace's time zone. Idempotent:
 * an occurrence that already exists is counted as a duplicate and left alone.
 */
export async function runRecurrence(db: DB, now: Date, opts: JobOptions = {}): Promise<RecurrenceCounts> {
  const log = opts.log ?? defaultLog;
  const counts: RecurrenceCounts = { created: 0, duplicates: 0, skipped: 0, deactivated: 0, capped: 0, errors: 0 };
  const localToday = sql`(${now.toISOString()}::timestamptz at time zone ${workspaces.timezone})::date`;
  const due = await db
    .select({ id: taskSeries.id })
    .from(taskSeries)
    .innerJoin(workspaces, eq(workspaces.id, taskSeries.workspaceId))
    .where(
      and(
        eq(taskSeries.active, true),
        opts.workspaceIds ? inArray(taskSeries.workspaceId, opts.workspaceIds) : undefined,
        sql`(${taskSeries.lastGeneratedDate} is null or ${taskSeries.lastGeneratedDate} < ${localToday}
             or (${taskSeries.endDate} is not null and ${taskSeries.endDate} < ${localToday}))`,
      ),
    )
    .orderBy(asc(taskSeries.createdAt));

  const offCache = new Map<string, OffDays>();
  for (const { id } of due) {
    if (opts.shouldStop?.()) break;
    try {
      const r = await processSeries(db, id, now, offCache, log);
      counts.created += r.created;
      counts.duplicates += r.duplicates;
      if (r.skipped) counts.skipped++;
      if (r.deactivated) counts.deactivated++;
      if (r.capped) counts.capped++;
    } catch (e) {
      counts.errors++;
      log(`recurrence: series ${id} failed: ${safeError(e)}`);
    }
  }
  return counts;
}


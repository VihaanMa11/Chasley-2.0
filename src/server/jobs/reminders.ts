import { and, asc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { memberships, taskReminders, tasks, workspaces } from "@/db/schema";
import { resolveSettings } from "@/lib/settings";
import type { Channel } from "@/lib/types";
import { notifyUser, taskUrl } from "@/server/notify";
import type { DB, JobOptions } from "./common";
import { classifyReminder, reminderBody } from "./rules";

export type ReminderCounts = { sent: number; closed: number; stale: number; inactive: number };

const BATCH = 200;

/**
 * Fire due task reminders: one in-app notification plus the reminder's own channel, to the
 * assignee. Reminders on completed or deleted tasks, for people who left, or more than 24 hours
 * late are marked sent without notifying anyone.
 */
export async function runReminders(db: DB, now: Date, opts: JobOptions = {}): Promise<ReminderCounts> {
  const counts: ReminderCounts = { sent: 0, closed: 0, stale: 0, inactive: 0 };
  for (;;) {
    if (opts.shouldStop?.()) break;
    const handled = await db.transaction(async (tx) => {
      const rows = await tx
        .select({
          id: taskReminders.id,
          channel: taskReminders.channel,
          fireAt: taskReminders.fireAt,
          taskId: tasks.id,
          seqNo: tasks.seqNo,
          title: tasks.title,
          status: tasks.status,
          deletedAt: tasks.deletedAt,
          dueAt: tasks.dueAt,
          assigneeId: tasks.assigneeId,
          workspaceId: tasks.workspaceId,
          timezone: workspaces.timezone,
          settings: workspaces.settings,
          assigneeActive: sql<boolean>`(${memberships.userId} is not null)`,
        })
        .from(taskReminders)
        .innerJoin(tasks, eq(tasks.id, taskReminders.taskId))
        .innerJoin(workspaces, eq(workspaces.id, tasks.workspaceId))
        .leftJoin(
          memberships,
          and(
            eq(memberships.workspaceId, tasks.workspaceId),
            eq(memberships.userId, tasks.assigneeId),
            isNull(memberships.deletedAt),
            eq(memberships.status, "active"),
          ),
        )
        .where(
          and(
            isNull(taskReminders.sentAt),
            lte(taskReminders.fireAt, now),
            opts.workspaceIds ? inArray(tasks.workspaceId, opts.workspaceIds) : undefined,
          ),
        )
        .orderBy(asc(taskReminders.fireAt))
        .limit(BATCH)
        .for("update", { of: taskReminders, skipLocked: true });
      if (!rows.length) return 0;

      for (const r of rows) {
        const decision = classifyReminder(
          { fireAt: r.fireAt, taskStatus: r.status, taskDeletedAt: r.deletedAt, assigneeActive: r.assigneeActive },
          now,
        );
        if (decision === "send") {
          await notifyUser(tx, {
            settings: resolveSettings(r.settings),
            workspaceId: r.workspaceId,
            userId: r.assigneeId,
            event: "task_reminder",
            title: `Reminder · T-${r.seqNo} ${r.title}`,
            body: reminderBody(r.dueAt, now, r.timezone),
            taskId: r.taskId,
            channels: [r.channel as Channel],
            url: taskUrl(r.seqNo),
          });
          counts.sent++;
        } else if (decision !== "not_due") counts[decision]++;
      }
      await tx
        .update(taskReminders)
        .set({ sentAt: now })
        .where(inArray(taskReminders.id, rows.map((r) => r.id)));
      return rows.length;
    });
    if (handled < BATCH) break;
  }
  return counts;
}

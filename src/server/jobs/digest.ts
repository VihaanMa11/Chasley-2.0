import { and, eq, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { holidays, memberships, tasks, workspaces } from "@/db/schema";
import { DEFAULT_SETTINGS, resolveSettings } from "@/lib/settings";
import { notifyUser } from "@/server/notify";
import { defaultLog, safeError, type DB, type JobOptions } from "./common";
import { dailySlotDue, digestLine, isOffDay, localClock } from "./rules";

export type DigestCounts = { workspaces: number; notified: number; errors: number };

const myTasksUrl = () => `${process.env.APP_URL ?? ""}/tasks/my`;

/**
 * The morning "pending tasks" reminder: once a day per workspace, at its morning reminder
 * time, everyone with overdue or due-today open tasks gets one summary. Not sent on weekly
 * offs or holidays.
 */
export async function runMorningDigest(db: DB, now: Date, opts: JobOptions = {}): Promise<DigestCounts> {
  const log = opts.log ?? defaultLog;
  const counts: DigestCounts = { workspaces: 0, notified: 0, errors: 0 };
  const list = await db
    .select({
      id: workspaces.id,
      timezone: workspaces.timezone,
      settings: workspaces.settings,
      lastOn: workspaces.lastMorningReminderOn,
    })
    .from(workspaces)
    .where(opts.workspaceIds ? inArray(workspaces.id, opts.workspaceIds) : undefined);

  for (const w of list) {
    const settings = resolveSettings(w.settings);
    const clock = localClock(now, w.timezone);
    const due = dailySlotDue({
      enabled: settings.morningReminderEnabled,
      time: settings.morningReminderTime,
      fallbackTime: DEFAULT_SETTINGS.morningReminderTime,
      lastRunOn: w.lastOn,
      localDate: clock.date,
      localHm: clock.hm,
    });
    if (!due) continue;
    try {
      const n = await db.transaction(async (tx) => {
        const [ws] = await tx
          .select({ lastOn: workspaces.lastMorningReminderOn, weeklyOffs: workspaces.weeklyOffs })
          .from(workspaces)
          .where(eq(workspaces.id, w.id))
          .for("update");
        if (!ws || ws.lastOn === clock.date) return -1;
        const hol = await tx
          .select({ date: holidays.date })
          .from(holidays)
          .where(and(eq(holidays.workspaceId, w.id), eq(holidays.date, clock.date)));
        if (isOffDay(clock.date, clock.weekday, ws.weeklyOffs, hol.map((h) => h.date))) return -1;

        const rows = await tx
          .select({
            userId: tasks.assigneeId,
            overdue: sql<number>`count(*) filter (where ${lt(tasks.dueAt, now)})::int`,
            dueToday: sql<number>`count(*) filter (where not ${lt(tasks.dueAt, now)})::int`,
          })
          .from(tasks)
          .innerJoin(
            memberships,
            and(eq(memberships.workspaceId, tasks.workspaceId), eq(memberships.userId, tasks.assigneeId)),
          )
          .where(
            and(
              eq(tasks.workspaceId, w.id),
              isNull(tasks.deletedAt),
              ne(tasks.status, "completed"),
              lt(tasks.dueAt, clock.endOfDay),
              isNull(memberships.deletedAt),
              eq(memberships.status, "active"),
              eq(memberships.taskAccess, true),
            ),
          )
          .groupBy(tasks.assigneeId);

        let sent = 0;
        for (const r of rows) {
          if (!r.overdue && !r.dueToday) continue;
          await notifyUser(tx, {
            settings,
            workspaceId: w.id,
            userId: r.userId,
            event: "daily_pending",
            title: "Your pending tasks",
            body: digestLine(r.overdue, r.dueToday),
            channels: settings.channelMatrix.daily_pending ?? [],
            url: myTasksUrl(),
          });
          sent++;
        }
        await tx.update(workspaces).set({ lastMorningReminderOn: clock.date }).where(eq(workspaces.id, w.id));
        return sent;
      });
      if (n >= 0) {
        counts.workspaces++;
        counts.notified += n;
      }
    } catch (e) {
      counts.errors++;
      log(`digest: workspace ${w.id} failed: ${safeError(e)}`);
    }
  }
  return counts;
}

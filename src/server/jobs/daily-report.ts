import { and, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { deliveries, memberships, notifications, tasks, users, workspaces } from "@/db/schema";
import { DEFAULT_SETTINGS, resolveSettings } from "@/lib/settings";
import { actorForUser } from "@/server/actor-db";
import { channelEnabled } from "@/server/notify";
import { defaultLog, safeError, type DB, type JobOptions } from "./common";
import { dailySlotDue, localClock, reportText, rowsInScope } from "./rules";

export type DailyReportCounts = { workspaces: number; reports: number; errors: number };

/**
 * The optional end-of-day report: admins and managers get one email with what was completed
 * today and what is still overdue, per person, for the people they can see.
 */
export async function runDailyReport(db: DB, now: Date, opts: JobOptions = {}): Promise<DailyReportCounts> {
  const log = opts.log ?? defaultLog;
  const counts: DailyReportCounts = { workspaces: 0, reports: 0, errors: 0 };
  const list = await db
    .select({ id: workspaces.id, timezone: workspaces.timezone, settings: workspaces.settings, lastOn: workspaces.lastDailyReportOn })
    .from(workspaces)
    .where(opts.workspaceIds ? inArray(workspaces.id, opts.workspaceIds) : undefined);

  for (const w of list) {
    const settings = resolveSettings(w.settings);
    const clock = localClock(now, w.timezone);
    const due = dailySlotDue({
      enabled: settings.dailyReportEnabled,
      time: settings.dailyReportTime,
      fallbackTime: DEFAULT_SETTINGS.dailyReportTime,
      lastRunOn: w.lastOn,
      localDate: clock.date,
      localHm: clock.hm,
    });
    if (!due) continue;
    try {
      const n = await db.transaction(async (tx) => {
        const [ws] = await tx
          .select({ lastOn: workspaces.lastDailyReportOn })
          .from(workspaces)
          .where(eq(workspaces.id, w.id))
          .for("update");
        if (!ws || ws.lastOn === clock.date) return -1;

        const done = and(eq(tasks.status, "completed"), gte(tasks.completedAt, clock.startOfDay));
        const open = sql`${tasks.status} <> 'completed'`;
        const stats = await tx
          .select({
            userId: tasks.assigneeId,
            name: sql<string>`trim(${users.firstName} || ' ' || ${users.lastName})`,
            completed: sql<number>`count(*) filter (where ${done})::int`,
            overdue: sql<number>`count(*) filter (where ${open} and ${lt(tasks.dueAt, now)})::int`,
            dueToday: sql<number>`count(*) filter (where ${open} and ${gte(tasks.dueAt, now)})::int`,
          })
          .from(tasks)
          .innerJoin(users, eq(users.id, tasks.assigneeId))
          .where(
            and(
              eq(tasks.workspaceId, w.id),
              isNull(tasks.deletedAt),
              sql`(${done} or (${open} and ${lt(tasks.dueAt, clock.endOfDay)}))`,
            ),
          )
          .groupBy(tasks.assigneeId, users.firstName, users.lastName);
        const rows = [...stats].sort((a, b) => b.overdue - a.overdue || a.name.localeCompare(b.name));

        const recipients = await tx
          .select({ userId: memberships.userId })
          .from(memberships)
          .where(
            and(
              eq(memberships.workspaceId, w.id),
              inArray(memberships.role, ["admin", "manager"]),
              isNull(memberships.deletedAt),
              eq(memberships.status, "active"),
              eq(memberships.taskAccess, true),
            ),
          );

        const dateLabel = clock.dt.toFormat("d LLL yyyy");
        const emailOn = channelEnabled(settings, "email");
        let sent = 0;
        for (const r of recipients) {
          const actor = await actorForUser(w.id, r.userId, tx);
          if (!actor) continue;
          const { short, body, table } = reportText(dateLabel, rowsInScope(rows, actor));
          const title = `Daily report · ${dateLabel}`;
          await tx.insert(notifications).values({
            workspaceId: w.id,
            userId: r.userId,
            event: "daily_report",
            title,
            body: short,
          });
          if (emailOn)
            await tx.insert(deliveries).values({
              workspaceId: w.id,
              userId: r.userId,
              channel: "email",
              event: "daily_report",
              payload: { title, body, table, url: `${process.env.APP_URL ?? ""}/dashboard`, linkLabel: "Open dashboard" },
            });
          sent++;
        }
        await tx.update(workspaces).set({ lastDailyReportOn: clock.date }).where(eq(workspaces.id, w.id));
        return sent;
      });
      if (n >= 0) {
        counts.workspaces++;
        counts.reports += n;
      }
    } catch (e) {
      counts.errors++;
      log(`daily-report: workspace ${w.id} failed: ${safeError(e)}`);
    }
  }
  return counts;
}

import { DateTime } from "luxon";
import { scopeOf } from "@/lib/permissions";

/**
 * Pure scheduling rules used by the worker's jobs. No database access here, so they can be
 * unit-tested directly.
 */

// ------------------------------------------------------------------ dates

const day = (iso: string) => DateTime.fromISO(iso, { zone: "UTC" });
export const addDays = (iso: string, n: number) => day(iso).plus({ days: n }).toISODate()!;

/** The calendar date and wall-clock time at `now` in a time zone. */
export function localClock(now: Date, zone: string) {
  const dt = DateTime.fromJSDate(now, { zone });
  const z = dt.isValid ? dt : DateTime.fromJSDate(now, { zone: "UTC" });
  return {
    dt: z,
    date: z.toISODate()!,
    hm: z.toFormat("HH:mm"),
    weekday: z.weekday,
    startOfDay: z.startOf("day").toUTC().toJSDate(),
    endOfDay: z.startOf("day").plus({ days: 1 }).toUTC().toJSDate(),
  };
}

// ------------------------------------------------------------------ recurrence

/** A long outage never creates more than this many days of occurrences (today and the 30 days before). */
export const CATCH_UP_DAYS = 31;

/**
 * Which dates a series still needs: everything after lastGeneratedDate up to today, but at most
 * CATCH_UP_DAYS days back. null when there is nothing to do.
 */
export function recurrenceWindow(args: {
  startDate: string;
  lastGeneratedDate: string | null;
  today: string;
  capDays?: number;
}): { from: string; to: string; capped: boolean } | null {
  const cap = args.capDays ?? CATCH_UP_DAYS;
  const after = args.lastGeneratedDate ? addDays(args.lastGeneratedDate, 1) : args.startDate;
  const earliest = addDays(args.today, -(cap - 1));
  const from = after < earliest ? earliest : after;
  if (from > args.today) return null;
  return { from: from < args.startDate ? args.startDate : from, to: args.today, capped: after < earliest };
}

// ------------------------------------------------------------------ reminders

export const REMINDER_STALE_MS = 24 * 3600e3;

export type ReminderDecision = "send" | "closed" | "stale" | "inactive" | "not_due";

/** What to do with a reminder at `now`. Every decision except not_due marks it sent. */
export function classifyReminder(
  r: { fireAt: Date; taskStatus: string; taskDeletedAt: Date | null; assigneeActive?: boolean },
  now: Date,
): ReminderDecision {
  if (r.fireAt.getTime() > now.getTime()) return "not_due";
  if (r.taskDeletedAt || r.taskStatus === "completed") return "closed";
  if (now.getTime() - r.fireAt.getTime() > REMINDER_STALE_MS) return "stale";
  if (r.assigneeActive === false) return "inactive";
  return "send";
}

/** "Due in 30 minutes (18 Dec 2026, 6:00 PM)" / "Overdue since 18 Dec 2026, 6:00 PM" */
export function reminderBody(dueAt: Date, now: Date, zone: string): string {
  const due = DateTime.fromJSDate(dueAt, { zone });
  const when = due.toFormat("d LLL yyyy, h:mm a");
  if (dueAt.getTime() <= now.getTime()) return `Overdue since ${when}`;
  const rel = due.toRelative({ base: DateTime.fromJSDate(now, { zone }) }) ?? "soon";
  return `Due ${rel} (${when})`;
}

// ------------------------------------------------------------------ daily jobs

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Once-a-day job gate: enabled, the local time has reached `time`, and it hasn't run today. */
export function dailySlotDue(args: {
  enabled: boolean;
  time: string | null | undefined;
  fallbackTime: string;
  lastRunOn: string | null;
  localDate: string;
  localHm: string;
}): boolean {
  if (!args.enabled) return false;
  if (args.lastRunOn === args.localDate) return false;
  const at = args.time && HM.test(args.time) ? args.time : args.fallbackTime;
  return args.localHm >= at;
}

export function isOffDay(localDate: string, weekday: number, weeklyOffs: number[], holidays: Iterable<string>): boolean {
  if (weeklyOffs.includes(weekday)) return true;
  for (const h of holidays) if (h === localDate) return true;
  return false;
}

/** "3 overdue, 2 due today" */
export function digestLine(overdue: number, dueToday: number): string {
  const parts: string[] = [];
  if (overdue) parts.push(`${overdue} overdue`);
  if (dueToday) parts.push(`${dueToday} due today`);
  return parts.join(", ") || "Nothing pending";
}

// ------------------------------------------------------------------ daily report

export type PersonStats = { userId: string; name: string; completed: number; overdue: number; dueToday: number };

/** Narrow the per-person rows to what a recipient may see (their task.view_all scope). */
export function rowsInScope(
  rows: PersonStats[],
  actor: { userId: string; teamIds: string[]; perms: Record<string, string | boolean> },
): PersonStats[] {
  const scope = scopeOf({ ...actor, role: "member" }, "task.view_all");
  if (scope === "all") return rows;
  const ids = new Set(scope === "team" ? [actor.userId, ...actor.teamIds] : [actor.userId]);
  return rows.filter((r) => ids.has(r.userId));
}

export function reportText(dateLabel: string, rows: PersonStats[]) {
  const sum = (k: "completed" | "overdue" | "dueToday") => rows.reduce((n, r) => n + r[k], 0);
  const completed = sum("completed");
  const overdue = sum("overdue");
  const dueToday = sum("dueToday");
  const short = `${completed} completed today, ${overdue} overdue`;
  const body =
    `${dateLabel}: ${completed} task${completed === 1 ? "" : "s"} completed, ${overdue} still overdue` +
    (dueToday ? `, ${dueToday} still due today.` : ".") +
    (rows.length ? "\n\nBy person:" : "\n\nNothing was completed or pending today.");
  const table = rows.length
    ? {
        headers: ["Person", "Completed today", "Overdue", "Still due today"],
        rows: rows.map((r) => [r.name, String(r.completed), String(r.overdue), String(r.dueToday)]),
      }
    : undefined;
  return { short, body, table };
}

// ------------------------------------------------------------------ deliveries

/** Waits before each retry: the first failure waits 1 minute, the fifth 12 hours. */
export const RETRY_DELAYS_MS = [60e3, 5 * 60e3, 30 * 60e3, 2 * 3600e3, 12 * 3600e3] as const;
/** The first try plus one retry per delay above; a delivery that fails them all is marked failed. */
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;

/** After `attempts` failed tries, when to try again, or null to give up. */
export function nextRetryAt(attempts: number, now: Date): Date | null {
  if (attempts >= MAX_ATTEMPTS || attempts < 1) return null;
  return new Date(now.getTime() + RETRY_DELAYS_MS[attempts - 1]);
}

/** Housekeeping cut-offs. */
export const KEEP_DELIVERIES_DAYS = 30;
export const KEEP_READ_NOTIFICATIONS_DAYS = 180;

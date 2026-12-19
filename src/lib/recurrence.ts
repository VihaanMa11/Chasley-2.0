import { DateTime } from "luxon";
import type { Frequency, RepeatRule } from "./types";

/**
 * Recurrence rules. Dates are plain 'YYYY-MM-DD' strings in the workspace's time zone.
 *
 * Off days: when rule.skipOffDays is not false,
 *  - holidays are always skipped;
 *  - weekly offs are skipped for daily and periodic rules (for weekly / monthly / custom
 *    rules the user picked the days explicitly, so those are kept).
 * A skipped day is not moved to another day; that occurrence simply does not happen.
 */
export type OffDays = { weeklyOffs: number[]; holidays: Set<string> | string[] };

const d = (iso: string) => DateTime.fromISO(iso, { zone: "UTC" });

function matches(rule: RepeatRule, day: DateTime, start: DateTime): boolean {
  switch (rule.kind) {
    case "daily":
      return true;
    case "weekly": {
      const days = rule.weekdays?.length ? rule.weekdays : [start.weekday];
      return days.includes(day.weekday);
    }
    case "monthly": {
      const dates = rule.monthDates?.length ? rule.monthDates : [start.day];
      const last = day.daysInMonth!;
      // a date beyond this month's length (e.g. 31 in April) falls on the month's last day
      return dates.some((x) => x === day.day || (x > last && day.day === last));
    }
    case "yearly": {
      if (day.month !== rule.month) return false;
      const last = day.daysInMonth!;
      return rule.day === day.day || (rule.day > last && day.day === last);
    }
    case "periodic": {
      const n = Math.max(1, Math.floor(rule.intervalDays || 1));
      const diff = Math.round(day.diff(start, "days").days);
      return diff >= 0 && diff % n === 0;
    }
    case "custom": {
      if (!rule.weekdays?.length || !rule.weekdays.includes(day.weekday)) return false;
      if (rule.every === "week") {
        const n = Math.max(1, Math.floor(rule.interval || 1));
        const weeks = Math.round(day.startOf("week").diff(start.startOf("week"), "weeks").weeks);
        return weeks >= 0 && weeks % n === 0;
      }
      const nth = rule.nthWeeks?.length ? rule.nthWeeks : [1];
      const weekOfMonth = Math.ceil(day.day / 7); // 1..5
      const isLast = day.day + 7 > day.daysInMonth!;
      return nth.includes(weekOfMonth) || (nth.includes(5) && isLast);
    }
  }
}

function isSkipped(rule: RepeatRule, day: DateTime, off: OffDays): boolean {
  if (rule.skipOffDays === false) return false;
  const iso = day.toISODate()!;
  const hol = off.holidays instanceof Set ? off.holidays.has(iso) : off.holidays.includes(iso);
  if (hol) return true;
  if ((rule.kind === "daily" || rule.kind === "periodic") && off.weeklyOffs.includes(day.weekday)) return true;
  return false;
}

/** All occurrence dates in [from, to] (inclusive), limited to [startDate, endDate]. */
export function occurrencesBetween(
  rule: RepeatRule,
  startDate: string,
  endDate: string | null,
  from: string,
  to: string,
  off: OffDays,
): string[] {
  const start = d(startDate);
  let cur = d(from) < start ? start : d(from);
  let last = d(to);
  if (endDate && d(endDate) < last) last = d(endDate);
  const out: string[] = [];
  let guard = 0;
  while (cur <= last && guard++ < 4000) {
    if (matches(rule, cur, start) && !isSkipped(rule, cur, off)) out.push(cur.toISODate()!);
    cur = cur.plus({ days: 1 });
  }
  return out;
}

/** The first occurrence on or after `from`, looking ahead at most ~3 years. */
export function nextOccurrence(
  rule: RepeatRule,
  startDate: string,
  endDate: string | null,
  from: string,
  off: OffDays,
): string | null {
  const horizon = d(from).plus({ days: 1100 }).toISODate()!;
  let cursor = from;
  // scan in yearly chunks so we stop early in the common case
  while (cursor <= horizon) {
    const chunkEnd = d(cursor).plus({ days: 366 }).toISODate()!;
    const found = occurrencesBetween(rule, startDate, endDate, cursor, chunkEnd, off);
    if (found.length) return found[0];
    if (endDate && chunkEnd >= endDate) return null;
    cursor = d(chunkEnd).plus({ days: 1 }).toISODate()!;
  }
  return null;
}

export function ruleFrequency(rule: RepeatRule | null | undefined): Frequency {
  return rule ? rule.kind : "once";
}

const WD = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const ORD = ["", "1st", "2nd", "3rd", "4th", "last"];

export function describeRule(rule: RepeatRule | null | undefined, endDate?: string | null): string {
  if (!rule) return "Does not repeat";
  let s: string;
  switch (rule.kind) {
    case "daily":
      s = "Every day";
      break;
    case "weekly":
      s = `Weekly on ${(rule.weekdays ?? []).map((w) => WD[w]).join(", ") || "the start day"}`;
      break;
    case "monthly":
      s = `Monthly on day ${(rule.monthDates ?? []).join(", ") || "of start"}`;
      break;
    case "yearly":
      s = `Yearly on ${DateTime.fromObject({ month: rule.month, day: Math.min(rule.day, 28) }).toFormat("LLLL")} ${rule.day}`;
      break;
    case "periodic":
      s = `Every ${rule.intervalDays} day${rule.intervalDays === 1 ? "" : "s"}`;
      break;
    case "custom":
      s =
        rule.every === "week"
          ? `Every ${rule.interval && rule.interval > 1 ? `${rule.interval} weeks` : "week"} on ${rule.weekdays.map((w) => WD[w]).join(", ")}`
          : `Monthly on the ${(rule.nthWeeks ?? [1]).map((n) => ORD[n]).join(" & ")} ${rule.weekdays.map((w) => WD[w]).join(", ")}`;
      break;
  }
  return endDate ? `${s}, until ${DateTime.fromISO(endDate).toFormat("d LLL yyyy")}` : s;
}

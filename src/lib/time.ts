import { DateTime } from "luxon";

export const DEFAULT_TZ = "Asia/Kolkata";

/** 'YYYY-MM-DD' + 'HH:MM' in a time zone → UTC Date */
export function zonedToUtc(dateISO: string, timeHM: string, zone: string): Date {
  const [h, m] = timeHM.split(":").map(Number);
  const dt = DateTime.fromISO(dateISO, { zone }).set({ hour: h || 0, minute: m || 0, second: 0, millisecond: 0 });
  if (!dt.isValid) throw new Error(`Invalid date/time: ${dateISO} ${timeHM}`);
  return dt.toUTC().toJSDate();
}

export function todayIn(zone: string): string {
  return DateTime.now().setZone(zone).toISODate()!;
}

export function nowIn(zone: string): DateTime {
  return DateTime.now().setZone(zone);
}

export function toZoned(d: Date | string, zone: string): DateTime {
  return (typeof d === "string" ? DateTime.fromISO(d) : DateTime.fromJSDate(d)).setZone(zone);
}

/** Split a UTC Date into the date and time a user would type, in a zone. */
export function splitZoned(d: Date, zone: string): { date: string; time: string } {
  const z = DateTime.fromJSDate(d).setZone(zone);
  return { date: z.toISODate()!, time: z.toFormat("HH:mm") };
}

export const RANGE_PRESETS = [
  "today",
  "yesterday",
  "this_week",
  "last_week",
  "next_week",
  "this_month",
  "last_month",
  "next_month",
  "this_year",
  "all",
  "custom",
] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];
export const RANGE_LABEL: Record<RangePreset, string> = {
  today: "Today",
  yesterday: "Yesterday",
  this_week: "This week",
  last_week: "Last week",
  next_week: "Next week",
  this_month: "This month",
  last_month: "Last month",
  next_month: "Next month",
  this_year: "This year",
  all: "All time",
  custom: "Custom",
};

/** A date range [from, to) in UTC for a preset, computed in the workspace zone. null = unbounded. */
export function rangeFor(
  preset: RangePreset,
  zone: string,
  custom?: { from?: string; to?: string },
): { from: Date | null; to: Date | null } {
  const now = DateTime.now().setZone(zone);
  const day = now.startOf("day");
  const week = now.startOf("week"); // ISO week, Monday
  const month = now.startOf("month");
  const r = (a: DateTime, b: DateTime) => ({ from: a.toUTC().toJSDate(), to: b.toUTC().toJSDate() });
  switch (preset) {
    case "today":
      return r(day, day.plus({ days: 1 }));
    case "yesterday":
      return r(day.minus({ days: 1 }), day);
    case "this_week":
      return r(week, week.plus({ weeks: 1 }));
    case "last_week":
      return r(week.minus({ weeks: 1 }), week);
    case "next_week":
      return r(week.plus({ weeks: 1 }), week.plus({ weeks: 2 }));
    case "this_month":
      return r(month, month.plus({ months: 1 }));
    case "last_month":
      return r(month.minus({ months: 1 }), month);
    case "next_month":
      return r(month.plus({ months: 1 }), month.plus({ months: 2 }));
    case "this_year":
      return r(now.startOf("year"), now.startOf("year").plus({ years: 1 }));
    case "custom": {
      const f = custom?.from ? DateTime.fromISO(custom.from, { zone }).startOf("day") : null;
      const t = custom?.to ? DateTime.fromISO(custom.to, { zone }).startOf("day").plus({ days: 1 }) : null;
      return {
        from: f?.isValid ? f.toUTC().toJSDate() : null,
        to: t?.isValid ? t.toUTC().toJSDate() : null,
      };
    }
    default:
      return { from: null, to: null };
  }
}

export function fmtDate(d: Date | string | null | undefined, zone: string): string {
  if (!d) return "—";
  return toZoned(d, zone).toFormat("d LLL yyyy");
}

export function fmtDateTime(d: Date | string | null | undefined, zone: string): string {
  if (!d) return "—";
  return toZoned(d, zone).toFormat("d LLL yyyy, h:mm a");
}

/** "in 3 hours", "2 days ago" */
export function relative(d: Date | string, base: Date = new Date()): string {
  const dt = typeof d === "string" ? DateTime.fromISO(d) : DateTime.fromJSDate(d);
  return dt.toRelative({ base: DateTime.fromJSDate(base) }) ?? "";
}

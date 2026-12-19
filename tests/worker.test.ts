import { describe, expect, it } from "vitest";
import { occurrencesBetween } from "@/lib/recurrence";
import { rowsInScope, reportText, type PersonStats } from "@/server/jobs/rules";
import {
  CATCH_UP_DAYS,
  MAX_ATTEMPTS,
  RETRY_DELAYS_MS,
  classifyReminder,
  dailySlotDue,
  digestLine,
  isOffDay,
  localClock,
  nextRetryAt,
  recurrenceWindow,
  reminderBody,
} from "@/server/jobs/rules";

const noOff = { weeklyOffs: [] as number[], holidays: [] as string[] };

describe("recurrenceWindow", () => {
  it("covers only today when yesterday was generated", () => {
    expect(recurrenceWindow({ startDate: "2026-12-01", lastGeneratedDate: "2026-12-17", today: "2026-12-18" })).toEqual({
      from: "2026-12-18",
      to: "2026-12-18",
      capped: false,
    });
  });

  it("has nothing to do once today is generated, or when the first occurrence is ahead", () => {
    expect(recurrenceWindow({ startDate: "2026-12-01", lastGeneratedDate: "2026-12-18", today: "2026-12-18" })).toBeNull();
    expect(recurrenceWindow({ startDate: "2026-12-25", lastGeneratedDate: "2026-12-25", today: "2026-12-18" })).toBeNull();
    expect(recurrenceWindow({ startDate: "2026-12-25", lastGeneratedDate: null, today: "2026-12-18" })).toBeNull();
  });

  it("starts at the start date when nothing was generated yet", () => {
    expect(recurrenceWindow({ startDate: "2026-12-15", lastGeneratedDate: null, today: "2026-12-18" })).toEqual({
      from: "2026-12-15",
      to: "2026-12-18",
      capped: false,
    });
  });

  it("catches up a few missed days", () => {
    const w = recurrenceWindow({ startDate: "2026-11-01", lastGeneratedDate: "2026-12-14", today: "2026-12-18" })!;
    expect(occurrencesBetween({ kind: "daily" }, "2026-11-01", null, w.from, w.to, noOff)).toEqual([
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
    ]);
  });

  it("caps a long outage at 31 days including today", () => {
    const w = recurrenceWindow({ startDate: "2025-01-01", lastGeneratedDate: "2026-09-01", today: "2026-12-18" })!;
    expect(w).toEqual({ from: "2026-11-18", to: "2026-12-18", capped: true });
    const dates = occurrencesBetween({ kind: "daily" }, "2025-01-01", null, w.from, w.to, noOff);
    expect(dates).toHaveLength(CATCH_UP_DAYS);
    expect(dates[0]).toBe("2026-11-18");
    expect(dates.at(-1)).toBe("2026-12-18");
  });

  it("is exactly at the cap without being capped", () => {
    const w = recurrenceWindow({ startDate: "2025-01-01", lastGeneratedDate: "2026-11-17", today: "2026-12-18" })!;
    expect(w).toEqual({ from: "2026-11-18", to: "2026-12-18", capped: false });
  });

  it("respects end dates and off days through occurrencesBetween", () => {
    const w = recurrenceWindow({ startDate: "2026-12-01", lastGeneratedDate: "2026-12-10", today: "2026-12-18" })!;
    // 2026-12-13 is a Sunday; 2026-12-15 a holiday; series ends 2026-12-16
    const dates = occurrencesBetween({ kind: "daily" }, "2026-12-01", "2026-12-16", w.from, w.to, {
      weeklyOffs: [7],
      holidays: ["2026-12-15"],
    });
    expect(dates).toEqual(["2026-12-11", "2026-12-12", "2026-12-14", "2026-12-16"]);
  });
});

describe("localClock", () => {
  it("uses the workspace time zone for the date", () => {
    const now = new Date("2026-12-18T20:00:00Z"); // 01:30 on the 19th in India
    expect(localClock(now, "Asia/Kolkata").date).toBe("2026-12-19");
    expect(localClock(now, "Asia/Kolkata").hm).toBe("01:30");
    expect(localClock(now, "America/New_York").date).toBe("2026-12-18");
    expect(localClock(now, "Asia/Kolkata").endOfDay.toISOString()).toBe("2026-12-19T18:30:00.000Z");
  });
});

describe("classifyReminder", () => {
  const now = new Date("2026-12-18T12:00:00Z");
  const base = { taskStatus: "pending", taskDeletedAt: null, assigneeActive: true };

  it("sends a reminder that just came due", () => {
    expect(classifyReminder({ ...base, fireAt: new Date("2026-12-18T11:59:00Z") }, now)).toBe("send");
    expect(classifyReminder({ ...base, fireAt: now }, now)).toBe("send");
  });
  it("waits for a reminder in the future", () => {
    expect(classifyReminder({ ...base, fireAt: new Date("2026-12-18T12:01:00Z") }, now)).toBe("not_due");
  });
  it("closes reminders of completed or deleted tasks", () => {
    expect(classifyReminder({ ...base, taskStatus: "completed", fireAt: now }, now)).toBe("closed");
    expect(classifyReminder({ ...base, taskDeletedAt: now, fireAt: now }, now)).toBe("closed");
  });
  it("drops reminders more than a day late", () => {
    expect(classifyReminder({ ...base, fireAt: new Date("2026-12-17T11:59:00Z") }, now)).toBe("stale");
    expect(classifyReminder({ ...base, fireAt: new Date("2026-12-17T12:00:00Z") }, now)).toBe("send");
  });
  it("does not remind people who left", () => {
    expect(classifyReminder({ ...base, assigneeActive: false, fireAt: now }, now)).toBe("inactive");
  });
  it("describes the due time", () => {
    expect(reminderBody(new Date("2026-12-18T12:30:00Z"), now, "UTC")).toBe("Due in 30 minutes (18 Dec 2026, 12:30 PM)");
    expect(reminderBody(new Date("2026-12-18T10:00:00Z"), now, "Asia/Kolkata")).toBe("Overdue since 18 Dec 2026, 3:30 PM");
  });
});

describe("daily jobs", () => {
  const slot = { enabled: true, time: "10:30", fallbackTime: "10:30", lastRunOn: null, localDate: "2026-12-18", localHm: "10:30" };
  it("runs once the local time reaches the slot", () => {
    expect(dailySlotDue(slot)).toBe(true);
    expect(dailySlotDue({ ...slot, localHm: "10:29" })).toBe(false);
    expect(dailySlotDue({ ...slot, localHm: "23:59" })).toBe(true);
  });
  it("runs at most once a day and only when enabled", () => {
    expect(dailySlotDue({ ...slot, lastRunOn: "2026-12-18" })).toBe(false);
    expect(dailySlotDue({ ...slot, lastRunOn: "2026-12-17" })).toBe(true);
    expect(dailySlotDue({ ...slot, enabled: false })).toBe(false);
  });
  it("falls back to the default time for a malformed setting", () => {
    expect(dailySlotDue({ ...slot, time: "9:5", localHm: "10:00" })).toBe(false);
    expect(dailySlotDue({ ...slot, time: "9:5", localHm: "10:31" })).toBe(true);
  });
  it("knows weekly offs and holidays", () => {
    expect(isOffDay("2026-12-20", 7, [7], [])).toBe(true);
    expect(isOffDay("2026-12-25", 5, [7], ["2026-12-25"])).toBe(true);
    expect(isOffDay("2026-12-18", 5, [6, 7], ["2026-12-25"])).toBe(false);
  });
  it("summarises the digest", () => {
    expect(digestLine(3, 2)).toBe("3 overdue, 2 due today");
    expect(digestLine(0, 1)).toBe("1 due today");
    expect(digestLine(4, 0)).toBe("4 overdue");
  });
});

describe("daily report", () => {
  const rows: PersonStats[] = [
    { userId: "a", name: "Asha", completed: 2, overdue: 1, dueToday: 0 },
    { userId: "b", name: "Ben", completed: 0, overdue: 3, dueToday: 1 },
    { userId: "c", name: "Chen", completed: 1, overdue: 0, dueToday: 2 },
  ];
  it("limits a manager to their team and themselves", () => {
    const mgr = { userId: "a", teamIds: ["b"], perms: { "task.view_all": "team" } };
    expect(rowsInScope(rows, mgr).map((r) => r.userId)).toEqual(["a", "b"]);
    expect(rowsInScope(rows, { ...mgr, perms: { "task.view_all": "all" } })).toHaveLength(3);
    expect(rowsInScope(rows, { ...mgr, perms: { "task.view_all": "none" } }).map((r) => r.userId)).toEqual(["a"]);
  });
  it("totals the rows", () => {
    const t = reportText("18 Dec 2026", rows);
    expect(t.short).toBe("3 completed today, 4 overdue");
    expect(t.body.startsWith("18 Dec 2026: 3 tasks completed, 4 still overdue, 3 still due today.")).toBe(true);
    expect(t.table?.rows[1]).toEqual(["Ben", "0", "3", "1"]);
  });
});

describe("delivery retries", () => {
  const now = new Date("2026-12-18T12:00:00Z");
  const wait = (attempts: number) => {
    const at = nextRetryAt(attempts, now);
    return at ? at.getTime() - now.getTime() : null;
  };
  it("backs off 1 m, 5 m, 30 m, 2 h, 12 h", () => {
    expect([1, 2, 3, 4, 5].map(wait)).toEqual([60e3, 300e3, 1800e3, 7200e3, 43200e3]);
    expect(RETRY_DELAYS_MS).toHaveLength(5);
  });
  it("gives up after the last retry", () => {
    expect(MAX_ATTEMPTS).toBe(6);
    expect(wait(6)).toBeNull();
    expect(wait(7)).toBeNull();
  });
});

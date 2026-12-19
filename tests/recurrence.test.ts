import { describe, expect, it } from "vitest";
import { describeRule, nextOccurrence, occurrencesBetween } from "@/lib/recurrence";

const noOff = { weeklyOffs: [], holidays: [] as string[] };
const sundayOff = { weeklyOffs: [7], holidays: ["2027-01-26"] };

describe("occurrencesBetween", () => {
  it("daily skips weekly offs and holidays", () => {
    // 2027-01-24 is a Sunday, 2027-01-26 a holiday
    const r = occurrencesBetween({ kind: "daily" }, "2027-01-22", null, "2027-01-22", "2027-01-27", sundayOff);
    expect(r).toEqual(["2027-01-22", "2027-01-23", "2027-01-25", "2027-01-27"]);
  });

  it("daily keeps off days when skipOffDays is false", () => {
    const r = occurrencesBetween(
      { kind: "daily", skipOffDays: false },
      "2027-01-23",
      null,
      "2027-01-23",
      "2027-01-24",
      sundayOff,
    );
    expect(r).toEqual(["2027-01-23", "2027-01-24"]);
  });

  it("weekly keeps an explicitly chosen weekly-off day", () => {
    const r = occurrencesBetween({ kind: "weekly", weekdays: [1, 7] }, "2027-01-01", null, "2027-01-01", "2027-01-14", sundayOff);
    expect(r).toEqual(["2027-01-03", "2027-01-04", "2027-01-10", "2027-01-11"]);
  });

  it("monthly 31st falls on the last day of short months", () => {
    const r = occurrencesBetween({ kind: "monthly", monthDates: [31] }, "2027-01-01", null, "2027-01-01", "2027-04-30", noOff);
    expect(r).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  });

  it("yearly on 29 Feb uses 28 Feb in non-leap years", () => {
    const r = occurrencesBetween({ kind: "yearly", month: 2, day: 29 }, "2027-01-01", null, "2027-01-01", "2028-12-31", noOff);
    expect(r).toEqual(["2027-02-28", "2028-02-29"]);
  });

  it("periodic counts from the start date", () => {
    const r = occurrencesBetween({ kind: "periodic", intervalDays: 3 }, "2027-03-01", null, "2027-03-02", "2027-03-10", noOff);
    expect(r).toEqual(["2027-03-04", "2027-03-07", "2027-03-10"]);
  });

  it("custom: every 2 weeks on Mon and Thu", () => {
    const r = occurrencesBetween(
      { kind: "custom", every: "week", interval: 2, weekdays: [1, 4] },
      "2027-03-01",
      null,
      "2027-03-01",
      "2027-03-31",
      noOff,
    );
    expect(r).toEqual(["2027-03-01", "2027-03-04", "2027-03-15", "2027-03-18", "2027-03-29"]);
  });

  it("custom: 2nd and last Saturday of the month", () => {
    const r = occurrencesBetween(
      { kind: "custom", every: "month", nthWeeks: [2, 5], weekdays: [6] },
      "2027-01-01",
      null,
      "2027-01-01",
      "2027-02-28",
      noOff,
    );
    expect(r).toEqual(["2027-01-09", "2027-01-30", "2027-02-13", "2027-02-27"]);
  });

  it("stops at the end date", () => {
    const r = occurrencesBetween({ kind: "daily" }, "2027-01-01", "2027-01-03", "2027-01-01", "2027-01-10", noOff);
    expect(r).toEqual(["2027-01-01", "2027-01-02", "2027-01-03"]);
  });
});

describe("nextOccurrence", () => {
  it("finds the next match across a year boundary", () => {
    expect(nextOccurrence({ kind: "yearly", month: 1, day: 5 }, "2027-01-01", null, "2027-01-06", noOff)).toBe("2028-01-05");
  });
  it("returns null after the end date", () => {
    expect(nextOccurrence({ kind: "weekly", weekdays: [1] }, "2027-01-01", "2027-01-02", "2027-01-01", noOff)).toBeNull();
  });
});

describe("describeRule", () => {
  it("reads naturally", () => {
    expect(describeRule({ kind: "weekly", weekdays: [1, 3] })).toBe("Weekly on Mon, Wed");
    expect(describeRule(null)).toBe("Does not repeat");
  });
});

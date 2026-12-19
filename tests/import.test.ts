import { describe, expect, it, vi } from "vitest";

// import-export.ts also holds the database-backed import/export; the pure parts tested here never touch it.
vi.mock("@/db", () => ({ db: {} }));

const {
  cleanCell,
  csvCell,
  dupeKey,
  headerProblem,
  mapHeaders,
  parseCsv,
  parseDue,
  parseFrequency,
  parsePriority,
  parseTime,
  repeatRuleFor,
  splitList,
  toCsv,
  validateRows,
  willImport,
  EXPORT_TASK_HEADERS,
} = await import("@/server/import-export");
const { zonedToUtc } = await import("@/lib/time");

const TZ = "Asia/Kolkata";

describe("csv writing", () => {
  it("quotes commas, quotes and new lines", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell('say "hi", then go')).toBe('"say ""hi"", then go"');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(42)).toBe("42");
  });

  it("defuses cells a spreadsheet would run as formulas", () => {
    expect(csvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(csvCell("+91 98765")).toBe("'+91 98765");
    expect(csvCell("-1")).toBe("'-1");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
  });

  it("starts with a byte-order mark and uses CRLF", () => {
    const out = toCsv([["a", "b"], ["1", "2"]]);
    expect(out.startsWith("﻿a,b\r\n1,2")).toBe(true);
  });

  it("round-trips through the parser, including the formula guard", () => {
    const out = toCsv([EXPORT_TASK_HEADERS, ["T-1", "=Fix, \"now\"", "line1\nline2"]]);
    const { headers, rows } = parseCsv(out);
    expect(headers[0]).toBe("Task no");
    expect(cleanCell(rows[0][1])).toBe('=Fix, "now"');
    expect(rows[0][2]).toBe("line1\nline2");
  });
});

describe("headers", () => {
  it("matches our own export format", () => {
    const m = mapHeaders(EXPORT_TASK_HEADERS);
    expect(m.columns.title).toEqual([1]);
    expect(m.columns.assignee).toEqual([8]);
    expect(m.columns.assigneeEmail).toEqual([9]);
    expect(m.columns.due).toEqual([11]);
    expect(m.columns.frequency).toEqual([14]);
    expect(m.ignored).toContain("Assigned by");
    expect(headerProblem(m)).toBeNull();
  });

  it("matches third-party headers regardless of case and spacing", () => {
    const m = mapHeaders(["﻿TASK TITLE", "assignee_email", "Target  Date", "PRIORITY", "category ", "Assigned To", "Due Date"]);
    expect(m.columns.title).toEqual([0]);
    expect(m.columns.assigneeEmail).toEqual([1]);
    expect(m.columns.due).toEqual([2, 6]);
    expect(m.columns.priority).toEqual([3]);
    expect(m.columns.category).toEqual([4]);
    expect(m.columns.assignee).toEqual([5]);
  });

  it("reports missing required columns", () => {
    expect(headerProblem(mapHeaders(["Title", "Priority"]))).toMatch(/assignee column.*due date column/);
  });
});

describe("parseDue", () => {
  it("reads the accepted date formats", () => {
    expect(parseDue("2027-01-26", TZ)).toEqual({ date: "2027-01-26", time: null });
    expect(parseDue("26/01/2027", TZ)).toEqual({ date: "2027-01-26", time: null });
    expect(parseDue("26-01-2027", TZ)).toEqual({ date: "2027-01-26", time: null });
    expect(parseDue("6/1/2027", TZ)).toEqual({ date: "2027-01-06", time: null });
    expect(parseDue("26 Jan 2027", TZ)).toEqual({ date: "2027-01-26", time: null });
    expect(parseDue("Jan 26, 2027", TZ)).toEqual({ date: "2027-01-26", time: null });
  });

  it("reads an optional time", () => {
    expect(parseDue("2027-01-26 18:30", TZ)).toEqual({ date: "2027-01-26", time: "18:30" });
    expect(parseDue("26/01/2027 6:30 PM", TZ)).toEqual({ date: "2027-01-26", time: "18:30" });
    expect(parseDue("26-01-2027 09:05:00", TZ)).toEqual({ date: "2027-01-26", time: "09:05" });
    expect(parseDue("26 Jan 2027, 12:15 am", TZ)).toEqual({ date: "2027-01-26", time: "00:15" });
  });

  it("converts timestamps with an offset into the workspace zone", () => {
    expect(parseDue("2027-01-26T13:00:00Z", TZ)).toEqual({ date: "2027-01-26", time: "18:30" });
    expect(parseDue("2027-01-26T20:00:00Z", TZ)).toEqual({ date: "2027-01-27", time: "01:30" });
  });

  it("rejects impossible or ambiguous dates", () => {
    expect(parseDue("", TZ)).toHaveProperty("error");
    expect(parseDue("31/02/2027", TZ)).toHaveProperty("error");
    expect(parseDue("01/13/2027", TZ)).toHaveProperty("error"); // month 13: it's DD/MM
    expect(parseDue("26/01/27", TZ)).toHaveProperty("error");
    expect(parseDue("next friday", TZ)).toHaveProperty("error");
    expect(parseDue("2027-01-26 25:00", TZ)).toHaveProperty("error");
  });
});

describe("value parsers", () => {
  it("parses times", () => {
    expect(parseTime("9:00")).toBe("09:00");
    expect(parseTime("12 PM")).toBe("12:00");
    expect(parseTime("12:30am")).toBe("00:30");
    expect(parseTime("1730")).toBe("17:30");
    expect(parseTime("13 PM")).toBeNull();
    expect(parseTime("soon")).toBeNull();
  });

  it("parses priorities", () => {
    expect(parsePriority("HIGH")).toBe("high");
    expect(parsePriority(" Med ")).toBe("medium");
    expect(parsePriority("low")).toBe("low");
    expect(parsePriority("")).toBeUndefined();
    expect(parsePriority("whenever")).toBeNull();
  });

  it("parses frequencies", () => {
    expect(parseFrequency("")).toBe("once");
    expect(parseFrequency("One Time")).toBe("once");
    expect(parseFrequency("one-time")).toBe("once");
    expect(parseFrequency("Daily")).toBe("daily");
    expect(parseFrequency("Periodically")).toBe("periodic");
    expect(parseFrequency("Annually")).toBe("yearly");
    expect(parseFrequency("fortnightly")).toBeNull();
  });

  it("derives repeat rules from the due date", () => {
    expect(repeatRuleFor("daily", "2027-01-26")).toEqual({ kind: "daily" });
    expect(repeatRuleFor("weekly", "2027-01-26")).toEqual({ kind: "weekly", weekdays: [2] }); // a Tuesday
    expect(repeatRuleFor("monthly", "2027-01-26")).toEqual({ kind: "monthly", monthDates: [26] });
    expect(repeatRuleFor("yearly", "2027-01-26")).toEqual({ kind: "yearly", month: 1, day: 26 });
    expect(repeatRuleFor("periodic", "2027-01-26")).toBeNull();
    expect(repeatRuleFor("custom", "2027-01-26")).toBeNull();
    expect(repeatRuleFor("once", "2027-01-26")).toBeNull();
  });

  it("splits tag lists", () => {
    expect(splitList("GST; Urgent ;gst")).toEqual(["GST", "Urgent"]);
    expect(splitList("a, b")).toEqual(["a", "b"]);
    expect(splitList("")).toEqual([]);
  });
});

describe("validateRows", () => {
  const asha = { id: "11111111-1111-4111-8111-111111111111", name: "Asha Admin", email: "asha@example.test" };
  const ravi = { id: "22222222-2222-4222-8222-222222222222", name: "Ravi Kumar", email: "ravi@example.test" };
  const ravi2 = { id: "33333333-3333-4333-8333-333333333333", name: "Ravi Kumar", email: "ravi.k@example.test" };
  const lookups = (over: Partial<Parameters<typeof validateRows>[2]> = {}) => ({
    members: [asha, ravi],
    categories: [{ id: "c1", name: "Accounts" }],
    tags: [{ id: "t1", name: "GST" }],
    canCreateLists: true,
    timezone: TZ,
    today: "2027-01-01",
    existing: new Set<string>(),
    ...over,
  });
  const opts = { makeRepeating: false, skipDuplicates: true };
  const run = (csv: string, lk = lookups(), o = opts) => {
    const { headers, rows } = parseCsv(csv);
    return validateRows(mapHeaders(headers), rows, lk, o);
  };

  it("maps a clean row", () => {
    const [r] = run("Title,Assignee Email,Due Date,Priority,Category,Tags,Frequency\nFile GST,ASHA@example.test,26/01/2027 11:00,medium,accounts,gst,One time");
    expect(r.errors).toEqual([]);
    expect(r).toMatchObject({
      row: 2,
      title: "File GST",
      assigneeId: asha.id,
      dueDate: "2027-01-26",
      dueTime: "11:00",
      priority: "medium",
      categoryId: "c1",
      tagIds: ["t1"],
      frequency: "once",
      repeat: null,
      duplicate: false,
    });
  });

  it("uses the separate time column and defaults", () => {
    const [a, b] = run("Task Title,Assigned To,Target Date,Due Time\nA,Ravi Kumar,2027-02-01,9:15 AM\nB,ravi@example.test,2027-02-01,");
    expect(a).toMatchObject({ assigneeId: ravi.id, dueTime: "09:15", priority: "high" });
    expect(b).toMatchObject({ assigneeId: ravi.id, dueTime: "18:00" });
  });

  it("falls back to the next matching column when the first is empty", () => {
    const [r] = run("Title,Due Date,Target Date,Assignee Email\nX,,03-02-2027,asha@example.test");
    expect(r.dueDate).toBe("2027-02-03");
  });

  it("flags rows it can't import", () => {
    const rows = run(
      [
        "Title,Assignee Email,Assigned To,Due Date,Priority",
        ",asha@example.test,,2027-01-26,",
        "A,nobody@example.test,,2027-01-26,",
        "B,,Someone Else,2027-01-26,",
        "C,asha@example.test,,31/02/2027,",
        "D,asha@example.test,,2027-01-26,soon",
        "E,,,2027-01-26,",
      ].join("\n"),
    );
    expect(rows.map((r) => r.errors.length > 0)).toEqual([true, true, true, true, true, true]);
    expect(rows[0].errors[0]).toMatch(/title/);
    expect(rows[1].errors[0]).toMatch(/nobody@example.test/);
    expect(rows[2].errors[0]).toMatch(/Someone Else/);
    expect(rows[3].errors[0]).toMatch(/valid date/);
    expect(rows[4].errors[0]).toMatch(/priority/);
    expect(rows[5].errors[0]).toMatch(/who the task is for/);
  });

  it("asks for an email when a name matches two people", () => {
    const [r] = run("Title,Assigned To,Due Date\nX,ravi kumar,2027-01-26", lookups({ members: [asha, ravi, ravi2] }));
    expect(r.errors[0]).toMatch(/More than one member/);
  });

  it("creates missing categories and tags only for people who may", () => {
    const csv = "Title,Assignee Email,Due Date,Category,Tags\nX,asha@example.test,2027-01-26,Logistics,GST;Dispatch";
    const [ok] = run(csv);
    expect(ok.errors).toEqual([]);
    expect(ok.newCategory).toBe("Logistics");
    expect(ok.newTags).toEqual(["Dispatch"]);
    expect(ok.tagIds).toEqual(["t1"]);
    const [no] = run(csv, lookups({ canCreateLists: false }));
    expect(no.errors.join(" ")).toMatch(/no category called “Logistics”/);
    expect(no.errors.join(" ")).toMatch(/no tag called “Dispatch”/);
  });

  it("imports repeating rows as one-time tasks unless asked, and never backdates a repeat", () => {
    const csv = "Title,Assignee Email,Due Date,Frequency\nA,asha@example.test,2027-01-26,Weekly\nB,asha@example.test,2026-12-01,Daily\nC,asha@example.test,2027-01-26,Periodically\nD,asha@example.test,2027-01-26,whenever";
    const plain = run(csv);
    expect(plain.map((r) => r.repeat)).toEqual([null, null, null, null]);
    expect(plain[0].warnings[0]).toMatch(/one-time/);
    expect(plain[3].warnings[0]).toMatch(/Unknown frequency/);

    const rep = run(csv, lookups(), { ...opts, makeRepeating: true });
    expect(rep[0].repeat).toEqual({ kind: "weekly", weekdays: [2] });
    expect(rep[1].repeat).toEqual({ kind: "daily" });
    expect(rep[1].dueDate).toBe("2027-01-01");
    expect(rep[2].repeat).toBeNull();
    expect(rep.every((r) => !r.errors.length)).toBe(true);
  });

  it("spots duplicates of existing tasks and of earlier rows", () => {
    const existing = new Set([dupeKey("Pay rent", asha.id, zonedToUtc("2027-01-05", "18:00", TZ))]);
    const csv = "Title,Assignee Email,Due Date\npay rent,asha@example.test,2027-01-05\nNew one,asha@example.test,2027-01-06\nNew one,asha@example.test,06/01/2027";
    const rows = run(csv, lookups({ existing }));
    expect(rows.map((r) => r.duplicate)).toEqual([true, false, true]);
    expect(rows[2].warnings[0]).toMatch(/row 3/);
    expect(rows.filter((r) => willImport(r, opts))).toHaveLength(1);
    expect(rows.filter((r) => willImport(r, { ...opts, skipDuplicates: false }))).toHaveLength(3);
  });
});

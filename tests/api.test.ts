import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createRateLimiter } from "@/app/api/v1/_lib/rate-limit";
import {
  commentBodySchema,
  createTaskSchema,
  defaultDueDate,
  listQuerySchema,
  parseTaskNumber,
  sha256Hex,
  statusBodySchema,
} from "@/app/api/v1/_lib/schemas";

describe("API keys", () => {
  it("are looked up by their hex SHA-256", () => {
    expect(sha256Hex("tk_example")).toBe(createHash("sha256").update("tk_example").digest("hex"));
    expect(sha256Hex("tk_example")).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("rate limit", () => {
  it("allows 120 requests a minute per key, then refuses until the window slides", () => {
    const rl = createRateLimiter(120, 60_000);
    const t0 = 1_000_000;
    for (let i = 0; i < 120; i++) expect(rl.hit("k", t0 + i * 10).ok).toBe(true);
    const blocked = rl.hit("k", t0 + 5_000);
    expect(blocked).toMatchObject({ ok: false, remaining: 0, resetAt: t0 + 60_000 });
    expect(rl.hit("other", t0 + 5_000).ok).toBe(true);
    // the oldest hit leaves the window after a minute
    expect(rl.hit("k", t0 + 60_000).ok).toBe(true);
    expect(rl.hit("k", t0 + 60_001).ok).toBe(false);
    expect(rl.hit("k", t0 + 120_000).remaining).toBe(119);
  });
});

describe("task numbers", () => {
  it.each([
    ["12", 12],
    ["T-12", 12],
    ["t12", 12],
    [" T-7 ", 7],
    [42, 42],
  ])("parses %s", (raw, n) => expect(parseTaskNumber(raw)).toBe(n));
  it.each(["0", "T-", "abc", "12a", "-3", "1.5", ""])("rejects %s", (raw) => expect(parseTaskNumber(raw)).toBeNull());
});

describe("list query", () => {
  it("applies defaults and coerces numbers", () => {
    expect(listQuerySchema.parse({})).toEqual({ limit: 50, offset: 0 });
    expect(listQuerySchema.parse({ status: "overdue", limit: "200", offset: "40", assignee: "Asha@Example.com" })).toEqual({
      status: "overdue",
      limit: 200,
      offset: 40,
      assignee: "asha@example.com",
    });
  });
  it("rejects bad values and unknown parameters", () => {
    expect(listQuerySchema.safeParse({ limit: "201" }).success).toBe(false);
    expect(listQuerySchema.safeParse({ limit: "0" }).success).toBe(false);
    expect(listQuerySchema.safeParse({ status: "late" }).success).toBe(false);
    expect(listQuerySchema.safeParse({ dueFrom: "2026-02-30" }).success).toBe(false);
    expect(listQuerySchema.safeParse({ due_from: "2026-02-01" }).success).toBe(false);
  });
});

describe("create task body", () => {
  it("fills the create form's defaults", () => {
    const b = createTaskSchema.parse({ title: "  Send invoice ", assignees: ["Ben@Example.com"] });
    expect(b).toMatchObject({
      title: "Send invoice",
      assignees: ["ben@example.com"],
      watchers: [],
      dueTime: "18:00",
      priority: "high",
      tags: [],
      checklist: [],
      links: [],
    });
    expect(b.reminders).toBeUndefined();
    expect(b.dueDate).toBeUndefined();
  });
  it("accepts repeat rules, reminders, links and a parent number", () => {
    const b = createTaskSchema.parse({
      title: "Stand-up notes",
      assignees: ["a@example.com"],
      dueDate: "2027-01-04",
      dueTime: "09:30",
      repeat: { kind: "weekly", weekdays: [1, 3, 5] },
      endDate: "2027-03-31",
      reminders: [{ channel: "email", amount: 15, unit: "minutes", direction: "before" }],
      links: [{ name: "Doc", url: "https://example.com/doc" }],
      parent: "T-12",
    });
    expect(b.parent).toBe(12);
    expect(b.repeat).toEqual({ kind: "weekly", weekdays: [1, 3, 5] });
  });
  it("rejects what the form would reject", () => {
    const bad = (x: Record<string, unknown>) => createTaskSchema.safeParse({ title: "x", assignees: ["a@example.com"], ...x }).success;
    expect(createTaskSchema.safeParse({ title: "x", assignees: [] }).success).toBe(false);
    expect(createTaskSchema.safeParse({ title: " ", assignees: ["a@example.com"] }).success).toBe(false);
    expect(bad({ assignees: ["not-an-email"] })).toBe(false);
    expect(bad({ dueTime: "25:00" })).toBe(false);
    expect(bad({ priority: "urgent" })).toBe(false);
    expect(bad({ repeat: { kind: "weekly", weekdays: [] } })).toBe(false);
    expect(bad({ links: [{ name: "x", url: "javascript:alert(1)" }] })).toBe(false);
    expect(bad({ parent: "nope" })).toBe(false);
    expect(bad({ assigneeIds: ["00000000-0000-0000-0000-000000000000"] })).toBe(false);
  });
});

describe("status and comment bodies", () => {
  it("validates", () => {
    expect(statusBodySchema.parse({ status: "completed", comment: "done" })).toEqual({ status: "completed", comment: "done" });
    expect(statusBodySchema.safeParse({ status: "overdue" }).success).toBe(false);
    expect(commentBodySchema.safeParse({ comment: "   " }).success).toBe(false);
    expect(commentBodySchema.parse({ comment: " hi " })).toEqual({ comment: "hi" });
  });
});

describe("default due date", () => {
  it("is today, or tomorrow from 17:00 in the workspace zone", () => {
    expect(defaultDueDate("Asia/Kolkata", new Date("2026-12-18T05:00:00Z"))).toBe("2026-12-18"); // 10:30
    expect(defaultDueDate("Asia/Kolkata", new Date("2026-12-18T11:30:00Z"))).toBe("2026-12-19"); // 17:00
    expect(defaultDueDate("UTC", new Date("2026-12-18T16:59:00Z"))).toBe("2026-12-18");
  });
});

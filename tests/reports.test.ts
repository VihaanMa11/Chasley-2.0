import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseDashboardQuery, rowHref, scoreBand, type LinkCtx } from "@/components/dashboard/query";
import type { Actor } from "@/server/actor";

// The report service imports the database module, which needs DATABASE_URL at import time (it
// does not connect until the first query). Use the local .env when there is one; the database
// tests below only run when a database is configured.
if (!process.env.DATABASE_URL && existsSync(".env")) process.loadEnvFile(".env");
// .env may hold real XpertApi and SMTP credentials: tests must never send real messages
for (const k of ["XPERTAPI_API_KEY", "XPERTAPI_USER_ID", "XPERTAPI_SESSION", "WHATSAPP_PROVIDER", "WHATSAPP_TOKEN", "SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"])
  delete process.env[k];
const hasDb = !!process.env.DATABASE_URL;
process.env.DATABASE_URL ??= "postgres://nobody@127.0.0.1:1/none";
const reports = await import("@/server/reports");
const { scoreOf, reportCsv } = reports;

const ME = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";
const CAT = "00000000-0000-4000-8000-0000000000c1";

describe("score", () => {
  it("is in-time ÷ total, rounded, and null with no tasks", () => {
    expect(scoreOf({ inTime: 0, total: 0 })).toBeNull();
    expect(scoreOf({ inTime: 3, total: 4 })).toBe(75);
    expect(scoreOf({ inTime: 2, total: 3 })).toBe(67);
    expect(scoreOf({ inTime: 5, total: 5 })).toBe(100);
  });

  it("bands: 70–100 good, 40–69 fair, 0–39 low", () => {
    expect(scoreBand(null)).toBe("none");
    expect(scoreBand(100)).toBe("good");
    expect(scoreBand(70)).toBe("good");
    expect(scoreBand(69)).toBe("fair");
    expect(scoreBand(40)).toBe("fair");
    expect(scoreBand(39)).toBe("low");
    expect(scoreBand(0)).toBe("low");
  });
});

describe("parseDashboardQuery", () => {
  it("defaults to this week, the table and the employees tab", () => {
    const q = parseDashboardQuery({});
    expect(q).toMatchObject({ range: "this_week", view: "table", tab: "employees", assigneeIds: [], q: "" });
  });

  it("rejects presets the dashboard doesn't offer and unknown tabs", () => {
    const q = parseDashboardQuery({ range: "next_week", tab: "nope", view: "pie" });
    expect(q).toMatchObject({ range: "this_week", tab: "employees", view: "table" });
  });

  it("keeps custom dates only for the custom range", () => {
    expect(parseDashboardQuery({ range: "custom", from: "2026-12-01", to: "2026-12-10" })).toMatchObject({ from: "2026-12-01", to: "2026-12-10" });
    expect(parseDashboardQuery({ range: "all", from: "2026-12-01" }).from).toBeUndefined();
    expect(parseDashboardQuery({ range: "custom", from: "1 Dec" }).from).toBeUndefined();
  });

  it("reads the same filter params as the task lists", () => {
    const q = parseDashboardQuery({ to_user: `${ME},bad`, cat: CAT, freq: "daily,never", q: "  gst  ", tab: "overdue" });
    expect(q).toMatchObject({ assigneeIds: [ME], categoryIds: [CAT], frequencies: ["daily"], q: "gst", tab: "overdue" });
  });
});

describe("rowHref", () => {
  const ctx = (over: Partial<LinkCtx> = {}, sp: Record<string, string> = {}): LinkCtx => ({
    q: parseDashboardQuery(sp),
    meId: ME,
    canViewAll: true,
    bounds: { from: "2026-12-14", to: "2026-12-20" },
    ...over,
  });
  const parse = (href: string | null) => {
    const u = new URL(href!, "http://x");
    return { path: u.pathname, p: Object.fromEntries(u.searchParams) };
  };

  it("opens All Tasks for an employee with the same range and the status", () => {
    const { path, p } = parse(rowHref(ctx({}, { cat: CAT }), "employees", { key: OTHER }, "overdue"));
    expect(path).toBe("/tasks/all");
    expect(p).toEqual({ range: "this_week", cat: CAT, to_user: OTHER, status: "overdue" });
  });

  it("maps in time / delayed to the completed tab and total to no status", () => {
    expect(parse(rowHref(ctx(), "employees", { key: OTHER }, "delayed")).p.status).toBe("completed");
    expect(parse(rowHref(ctx(), "employees", { key: OTHER }, "total")).p.status).toBeUndefined();
  });

  it("drops the range for all time", () => {
    expect(parse(rowHref(ctx({}, { range: "all" }), "categories", { key: CAT }, "pending")).p).toEqual({ cat: CAT, status: "pending" });
  });

  it("falls back to My Tasks / Delegated without All Tasks access", () => {
    const c = ctx({ canViewAll: false });
    expect(parse(rowHref(c, "employees", { key: ME }, "pending")).path).toBe("/tasks/my");
    expect(parse(rowHref(c, "employees", { key: ME }, "pending")).p.to_user).toBeUndefined();
    expect(parse(rowHref(c, "employees", { key: OTHER }, "pending"))).toEqual({
      path: "/tasks/delegated",
      p: { range: "this_week", to_user: OTHER, status: "pending" },
    });
    expect(parse(rowHref(c, "categories", { key: CAT }, "total")).path).toBe("/tasks/my");
  });

  it("uses My Tasks / Delegated for the personal tabs", () => {
    expect(parse(rowHref(ctx(), "mine", { key: CAT }, "total"))).toEqual({ path: "/tasks/my", p: { range: "this_week", cat: CAT } });
    expect(parse(rowHref(ctx(), "delegated", { key: OTHER }, "inProgress")).p).toMatchObject({ to_user: OTHER, status: "in_progress" });
  });

  it("turns a day or a month into a custom range, clipped to the selected range", () => {
    expect(parse(rowHref(ctx(), "daily", { key: "2026-12-15" }, "total")).p).toEqual({ range: "custom", from: "2026-12-15", to: "2026-12-15" });
    expect(parse(rowHref(ctx(), "monthly", { key: "2026-12" }, "total")).p).toEqual({ range: "custom", from: "2026-12-14", to: "2026-12-20" });
    const all = ctx({ bounds: { from: null, to: null } }, { range: "all" });
    expect(parse(rowHref(all, "monthly", { key: "2027-02" }, "overdue")).p).toEqual({ range: "custom", from: "2027-02-01", to: "2027-02-28", status: "overdue" });
  });

  it("links the no-category row, groups and in-time / delayed counts to exact lists", () => {
    expect(rowHref(ctx(), "categories", { key: null }, "total")).toBe("/tasks/all?range=this_week&cat=none");
    expect(rowHref(ctx(), "groups", { key: OTHER }, "total")).toContain(`grp=${OTHER}`);
    const delayed = rowHref(ctx(), "categories", { key: OTHER }, "delayed")!;
    expect(delayed).toContain("status=completed");
    expect(delayed).toContain("timing=delayed");
    expect(rowHref(ctx(), "daily", { key: null }, "total")).toBeNull();
  });
});

describe("reportCsv", () => {
  const row = {
    key: OTHER,
    label: "=HYPERLINK(1)",
    color: null,
    avatarUrl: null,
    total: 4,
    overdue: 1,
    pending: 1,
    inProgress: 0,
    completed: 2,
    inTime: 1,
    delayed: 1,
    score: 25,
    overdueSince: "2026-12-01T10:00:00.000Z",
    overdueDays: 17,
  };

  it("writes counts and percentages and neutralises formulas", () => {
    const [head, line] = reportCsv("employees", [row], "UTC").split("\r\n");
    expect(head).toBe("Employee,Total,Score,Overdue,Overdue %,Pending,Pending %,In progress,In progress %,In time,In time %,Delayed,Delayed %");
    expect(line).toBe("'=HYPERLINK(1),4,25,1,25,1,25,0,0,1,25,1,25");
  });

  it("has its own columns for the overdue tab", () => {
    const [head, line] = reportCsv("overdue", [{ ...row, label: "Asha" }], "UTC").split("\r\n");
    expect(head).toBe("Employee,Overdue,Score,Overdue since,Days overdue,Total");
    expect(line).toBe("Asha,1,25,2026-12-01 10:00,17,4");
  });
});

// ------------------------------------------------------------------ against the dev database

describe.skipIf(!hasDb)("reports in SQL", async () => {
  const { and, eq, isNull, sql } = await import("drizzle-orm");
  const { db } = await import("@/db");
  const { memberships, tasks, workspaces } = await import("@/db/schema");
  const { resolvePermissions } = await import("@/lib/permissions");
  const { resolveSettings } = await import("@/lib/settings");
  const { listTasks } = await import("@/server/tasks");

  async function actorFor(role: "admin" | "manager" | "member"): Promise<Actor | null> {
    const [row] = await db
      .select({ m: memberships, w: workspaces })
      .from(memberships)
      .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
      .where(and(eq(memberships.role, role), isNull(memberships.deletedAt)))
      .limit(1);
    if (!row) return null;
    const team = await db.execute<{ user_id: string }>(sql`
      with recursive team as (
        select user_id from memberships where workspace_id = ${row.w.id} and reports_to = ${row.m.userId} and deleted_at is null
        union
        select m.user_id from memberships m join team t on m.reports_to = t.user_id where m.workspace_id = ${row.w.id} and m.deleted_at is null
      ) select user_id from team where user_id <> ${row.m.userId}`);
    const settings = resolveSettings(row.w.settings);
    return {
      userId: row.m.userId,
      workspaceId: row.w.id,
      role: row.m.role,
      perms: resolvePermissions(row.m.role, settings),
      teamIds: team.map((t) => t.user_id),
      settings,
      timezone: row.w.timezone,
    };
  }

  const all = parseDashboardQuery({ range: "all" });

  it("partitions the total and matches a recount of the raw tasks", async () => {
    const actor = await actorFor("admin");
    if (!actor) return;
    const sum = await reports.getReportSummary(actor, all);
    expect(sum.overdue + sum.pending + sum.inProgress + sum.completed).toBe(sum.total);
    expect(sum.inTime + sum.delayed).toBeLessThanOrEqual(sum.completed);

    const raw = await db
      .select({ status: tasks.status, dueAt: tasks.dueAt, completedAt: tasks.completedAt })
      .from(tasks)
      .where(and(...reports.reportConds(actor, all)));
    const now = Date.now();
    const overdue = raw.filter((t) => t.status !== "completed" && t.dueAt.getTime() < now).length;
    const inTime = raw.filter((t) => t.status === "completed" && t.completedAt && t.completedAt <= t.dueAt).length;
    expect(sum.total).toBe(raw.length);
    expect(sum.overdue).toBe(overdue);
    expect(sum.inTime).toBe(inTime);
  });

  it("adds up across the per-employee, per-category, daily and monthly reports", async () => {
    const actor = await actorFor("admin");
    if (!actor) return;
    const sum = await reports.getReportSummary(actor, all);
    for (const tab of ["employees", "categories", "daily", "monthly"] as const) {
      const rows = await reports.getReport(actor, all, tab);
      const total = rows.reduce((s, r) => s + r.total, 0);
      const overdue = rows.reduce((s, r) => s + r.overdue, 0);
      const inTime = rows.reduce((s, r) => s + r.inTime, 0);
      expect({ tab, total, overdue, inTime }).toEqual({ tab, total: sum.total, overdue: sum.overdue, inTime: sum.inTime });
      for (const r of rows) expect(r.score).toBe(scoreOf(r));
    }
    const overdueRows = await reports.getReport(actor, all, "overdue");
    expect(overdueRows.reduce((s, r) => s + r.overdue, 0)).toBe(sum.overdue);
    for (const r of overdueRows) expect(r.overdueSince && r.overdue > 0).toBeTruthy();
  });

  it("counts only what a member may see, like the task lists do", async () => {
    const actor = await actorFor("member");
    if (!actor) return;
    const sum = await reports.getReportSummary(actor, all);
    const { counts } = await listTasks(actor, "all", { range: "all" }, 1);
    expect(sum.total).toBe(counts.total);
    expect(sum.overdue).toBe(counts.overdue);
    const mine = await reports.getReport(actor, all, "mine");
    const { counts: my } = await listTasks(actor, "my", { range: "all" }, 1);
    expect(mine.reduce((s, r) => s + r.total, 0)).toBe(my.total);
    const delegated = await reports.getReport(actor, all, "delegated");
    const { counts: dl } = await listTasks(actor, "delegated", { range: "all" }, 1);
    expect(delegated.reduce((s, r) => s + r.total, 0)).toBe(dl.total);
  });
});

describe("exportSearch", async () => {
  const { exportSearch } = await import("@/components/dashboard/query");
  it("always names the range, so all time doesn't fall back to this week", () => {
    const q = parseDashboardQuery({ range: "all", tab: "overdue" });
    expect(parseDashboardQuery(Object.fromEntries(new URLSearchParams(exportSearch(q))))).toEqual(q);
    const c = parseDashboardQuery({ range: "custom", from: "2026-12-01", to: "2026-12-05", cat: CAT, q: "gst" });
    expect(parseDashboardQuery(Object.fromEntries(new URLSearchParams(exportSearch(c))))).toEqual(c);
  });
});

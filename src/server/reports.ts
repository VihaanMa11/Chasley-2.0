import { and, eq, gt, inArray, isNull, ne, sql, type SQL } from "drizzle-orm";
import { DateTime } from "luxon";
import Papa from "papaparse";
import { db } from "@/db";
import { categories, groups, tags, taskTags, tasks, users } from "@/db/schema";
import { rangeFor, type RangePreset } from "@/lib/time";
import type { Frequency } from "@/lib/types";
import type { Actor } from "./actor";
import { filterConds, statusCond, visibilityCond } from "./tasks";

// Task dashboard reports. Everything is counted in SQL (count(*) filter (where …)) over the tasks
// the actor may see (visibilityCond), never deleted ones, with the dashboard filters applied to the
// due date. Status buckets come from statusCond(), so overdue / pending / in progress / completed
// partition the total. In time = completed at or before due; delayed = completed after due.

export type ReportTab = "employees" | "categories" | "mine" | "delegated" | "daily" | "monthly" | "overdue" | "tags" | "groups";

export type ReportFilters = {
  range: RangePreset;
  from?: string;
  to?: string;
  assigneeIds: string[];
  categoryIds: string[];
  tagIds: string[];
  frequencies: Frequency[];
  q: string;
};

export type ReportCounts = {
  total: number;
  overdue: number;
  pending: number;
  inProgress: number;
  completed: number;
  inTime: number;
  delayed: number;
};

export type ReportRow = ReportCounts & {
  /** user / category / tag / group id, 'YYYY-MM-DD' (daily) or 'YYYY-MM' (monthly); null = "No category" */
  key: string | null;
  label: string;
  color: string | null;
  avatarUrl: string | null;
  score: number | null;
  /** overdue tab: due time of the oldest overdue task (ISO) and how many whole days ago that was */
  overdueSince: string | null;
  overdueDays: number | null;
};

export type ReportSummary = ReportCounts & { score: number | null };

/**
 * Productivity score, 0–100, for a set of tasks in the selected range:
 *   round(100 × tasks completed in time ÷ all tasks)
 *
 * ASSUMPTION: the original product does not show its formula. This is our working assumption and
 * the customer must confirm it before go-live. Change the formula here only; every screen and export
 * uses this function. Colour bands (70–100 / 40–69 / 0–39) live in components/dashboard/query.ts.
 */
export function scoreOf(c: Pick<ReportCounts, "inTime" | "total">): number | null {
  if (!c.total) return null;
  return Math.round((100 * c.inTime) / c.total);
}

const countCols = () => ({
  total: sql<number>`count(*)::int`,
  overdue: sql<number>`(count(*) filter (where ${statusCond("overdue")}))::int`,
  pending: sql<number>`(count(*) filter (where ${statusCond("pending")}))::int`,
  inProgress: sql<number>`(count(*) filter (where ${statusCond("in_progress")}))::int`,
  completed: sql<number>`(count(*) filter (where ${statusCond("completed")}))::int`,
  inTime: sql<number>`(count(*) filter (where ${tasks.status} = 'completed' and ${tasks.completedAt} <= ${tasks.dueAt}))::int`,
  delayed: sql<number>`(count(*) filter (where ${tasks.status} = 'completed' and ${tasks.completedAt} > ${tasks.dueAt}))::int`,
});

function pickCounts(r: ReportCounts): ReportCounts {
  return {
    total: r.total,
    overdue: r.overdue,
    pending: r.pending,
    inProgress: r.inProgress,
    completed: r.completed,
    inTime: r.inTime,
    delayed: r.delayed,
  };
}

/** Tasks the actor may see, not deleted, narrowed by the dashboard filters (dates apply to the due date). */
export function reportConds(actor: Actor, f: ReportFilters): SQL[] {
  return [
    ...filterConds(actor, {
      range: f.range,
      from: f.from,
      to: f.to,
      assigneeIds: f.assigneeIds,
      categoryIds: f.categoryIds,
      tagIds: f.tagIds,
      frequencies: f.frequencies,
      q: f.q,
    }),
    visibilityCond(actor),
    isNull(tasks.deletedAt),
  ];
}

export async function getReportSummary(actor: Actor, f: ReportFilters): Promise<ReportSummary> {
  const [r] = await db
    .select(countCols())
    .from(tasks)
    .where(and(...reportConds(actor, f)));
  const c = pickCounts(r);
  return { ...c, score: scoreOf(c) };
}

const fullName = sql<string>`trim(${users.firstName} || ' ' || ${users.lastName})`;

function row(
  r: ReportCounts & { key: string | null; label: string | null; color?: string | null; avatarUrl?: string | null },
  extra: Partial<ReportRow> = {},
): ReportRow {
  const c = pickCounts(r);
  return {
    ...c,
    key: r.key,
    label: r.label ?? "",
    color: r.color ?? null,
    avatarUrl: r.avatarUrl ?? null,
    score: scoreOf(c),
    overdueSince: null,
    overdueDays: null,
    ...extra,
  };
}

const byLabel = (a: ReportRow, b: ReportRow) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" });

async function perAssignee(conds: SQL[]): Promise<ReportRow[]> {
  const rows = await db
    .select({ key: users.id, label: fullName, avatarUrl: users.avatarUrl, ...countCols() })
    .from(tasks)
    .innerJoin(users, eq(users.id, tasks.assigneeId))
    .where(and(...conds))
    .groupBy(users.id);
  return rows.map((r) => row(r)).sort(byLabel);
}

async function perCategory(conds: SQL[]): Promise<ReportRow[]> {
  const rows = await db
    .select({
      key: categories.id,
      label: categories.name,
      color: categories.color,
      sortOrder: categories.sortOrder,
      ...countCols(),
    })
    .from(tasks)
    .leftJoin(categories, eq(categories.id, tasks.categoryId))
    .where(and(...conds))
    .groupBy(categories.id);
  return rows
    .sort((a, b) =>
      a.key === null ? 1 : b.key === null ? -1 : (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || (a.label ?? "").localeCompare(b.label ?? ""),
    )
    .map((r) => row({ ...r, label: r.key ? r.label : "No category" }));
}

/** Per due day or due month, in the workspace time zone. */
async function perPeriod(conds: SQL[], tz: string, fmt: "YYYY-MM-DD" | "YYYY-MM"): Promise<ReportRow[]> {
  // key must stay the first column: GROUP BY / ORDER BY 1 (the zone is a bind parameter, so the
  // expression can't be repeated in GROUP BY).
  const rows = await db
    .select({
      key: sql<string>`to_char(${tasks.dueAt} at time zone ${tz}, ${fmt})`,
      ...countCols(),
    })
    .from(tasks)
    .where(and(...conds))
    .groupBy(sql`1`)
    .orderBy(sql`1`);
  return rows.map((r) => row({ ...r, label: r.key }));
}

async function perTag(conds: SQL[], onlyTagIds: string[]): Promise<ReportRow[]> {
  const rows = await db
    .select({ key: tags.id, label: tags.name, color: tags.color, ...countCols() })
    .from(tasks)
    .innerJoin(taskTags, eq(taskTags.taskId, tasks.id))
    .innerJoin(tags, eq(tags.id, taskTags.tagId))
    .where(and(...conds, isNull(tags.deletedAt), onlyTagIds.length ? inArray(tags.id, onlyTagIds) : undefined))
    .groupBy(tags.id);
  return rows.map((r) => row(r)).sort(byLabel);
}

async function perGroup(conds: SQL[]): Promise<ReportRow[]> {
  const rows = await db
    .select({ key: groups.id, label: groups.name, ...countCols() })
    .from(tasks)
    .innerJoin(groups, eq(groups.id, tasks.groupId))
    .where(and(...conds, isNull(groups.deletedAt)))
    .groupBy(groups.id);
  return rows.map((r) => row(r)).sort(byLabel);
}

async function overdueByAssignee(conds: SQL[]): Promise<ReportRow[]> {
  const overdue = statusCond("overdue");
  const rows = await db
    .select({
      key: users.id,
      label: fullName,
      avatarUrl: users.avatarUrl,
      ...countCols(),
      sinceMs: sql<number | null>`(extract(epoch from min(${tasks.dueAt}) filter (where ${overdue})) * 1000)::float8`,
    })
    .from(tasks)
    .innerJoin(users, eq(users.id, tasks.assigneeId))
    .where(and(...conds))
    .groupBy(users.id)
    .having(gt(sql`count(*) filter (where ${overdue})`, 0));
  const now = Date.now();
  return rows
    .map((r) =>
      row(r, {
        overdueSince: r.sinceMs == null ? null : new Date(r.sinceMs).toISOString(),
        overdueDays: r.sinceMs == null ? null : Math.max(0, Math.floor((now - r.sinceMs) / 864e5)),
      }),
    )
    .sort((a, b) => b.overdue - a.overdue || (a.overdueSince ?? "").localeCompare(b.overdueSince ?? "") || byLabel(a, b));
}

/** The rows of one report tab. */
export async function getReport(actor: Actor, f: ReportFilters, tab: ReportTab): Promise<ReportRow[]> {
  const base = reportConds(actor, f);
  switch (tab) {
    case "employees":
      return perAssignee(base);
    case "categories":
      return perCategory(base);
    case "mine":
      return perCategory([...base, eq(tasks.assigneeId, actor.userId)]);
    case "delegated":
      // same rule as the Delegated task list: I assigned it to someone else
      return perAssignee([...base, eq(tasks.assignerId, actor.userId), ne(tasks.assigneeId, actor.userId)]);
    case "daily":
      return perPeriod(base, actor.timezone, "YYYY-MM-DD");
    case "monthly":
      return perPeriod(base, actor.timezone, "YYYY-MM");
    case "overdue":
      return overdueByAssignee(base);
    case "tags":
      return perTag(base, f.tagIds);
    case "groups":
      return perGroup(base);
  }
}

/** The selected range as inclusive dates in the workspace zone (null = open-ended). */
export function rangeDates(tz: string, f: Pick<ReportFilters, "range" | "from" | "to">): { from: string | null; to: string | null } {
  const { from, to } = rangeFor(f.range, tz, { from: f.from, to: f.to });
  return {
    from: from ? DateTime.fromJSDate(from).setZone(tz).toISODate() : null,
    to: to ? DateTime.fromJSDate(to).setZone(tz).minus({ days: 1 }).toISODate() : null,
  };
}

// ------------------------------------------------------------------ CSV

const FIRST_COLUMN: Record<ReportTab, string> = {
  employees: "Employee",
  categories: "Category",
  mine: "Category",
  delegated: "Assigned to",
  daily: "Due date",
  monthly: "Due month",
  overdue: "Employee",
  tags: "Tag",
  groups: "Group",
};

const pct = (n: number, total: number) => (total ? Math.round((100 * n) / total) : 0);

/** Stop spreadsheet apps from treating a cell as a formula. */
function cell(v: string | number | null): string | number {
  if (v === null) return "";
  if (typeof v === "number") return v;
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

export function reportCsv(tab: ReportTab, rows: ReportRow[], tz: string): string {
  if (tab === "overdue") {
    return Papa.unparse({
      fields: [FIRST_COLUMN[tab], "Overdue", "Score", "Overdue since", "Days overdue", "Total"],
      data: rows.map((r) => [
        cell(r.label),
        r.overdue,
        cell(r.score),
        r.overdueSince ? DateTime.fromISO(r.overdueSince).setZone(tz).toFormat("yyyy-MM-dd HH:mm") : "",
        cell(r.overdueDays),
        r.total,
      ]),
    });
  }
  return Papa.unparse({
    fields: [
      FIRST_COLUMN[tab],
      "Total",
      "Score",
      "Overdue",
      "Overdue %",
      "Pending",
      "Pending %",
      "In progress",
      "In progress %",
      "In time",
      "In time %",
      "Delayed",
      "Delayed %",
    ],
    data: rows.map((r) => [
      cell(r.label),
      r.total,
      cell(r.score),
      r.overdue,
      pct(r.overdue, r.total),
      r.pending,
      pct(r.pending, r.total),
      r.inProgress,
      pct(r.inProgress, r.total),
      r.inTime,
      pct(r.inTime, r.total),
      r.delayed,
      pct(r.delayed, r.total),
    ]),
  });
}

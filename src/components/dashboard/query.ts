// Dashboard URL state, score bands and links into the task lists. Plain functions, safe on the
// server and in the browser (no database imports: only types come from server/reports).
import { parseTaskQuery } from "@/lib/task-query";
import type { RangePreset } from "@/lib/time";
import type { ReportFilters, ReportRow, ReportTab } from "@/server/reports";

export const REPORT_TABS = [
  "employees",
  "categories",
  "mine",
  "delegated",
  "daily",
  "monthly",
  "overdue",
  "tags",
  "groups",
] as const satisfies readonly ReportTab[];

export const TAB_LABEL: Record<ReportTab, string> = {
  employees: "Employees",
  categories: "Categories",
  mine: "My report",
  delegated: "Delegated",
  daily: "Daily",
  monthly: "Monthly",
  overdue: "Overdue",
  tags: "Tags",
  groups: "Groups",
};

export const FIRST_COL_LABEL: Record<ReportTab, string> = {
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

/** Date presets offered on the dashboard (they apply to the due date). */
export const DASH_RANGES = [
  "today",
  "yesterday",
  "this_week",
  "last_week",
  "this_month",
  "last_month",
  "this_year",
  "all",
  "custom",
] as const satisfies readonly RangePreset[];
export const DEFAULT_RANGE = "this_week" satisfies RangePreset;

export const DASH_VIEWS = ["table", "charts"] as const;
export type DashView = (typeof DASH_VIEWS)[number];

export type DashboardQuery = ReportFilters & { tab: ReportTab; view: DashView };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export function parseDashboardQuery(sp: SP): DashboardQuery {
  const t = parseTaskQuery(sp, { range: DEFAULT_RANGE });
  const range = (DASH_RANGES as readonly string[]).includes(t.range) ? t.range : DEFAULT_RANGE;
  const tab = one(sp.tab);
  const view = one(sp.view);
  return {
    range,
    from: range === "custom" ? t.from : undefined,
    to: range === "custom" ? t.to : undefined,
    assigneeIds: t.assigneeIds,
    categoryIds: t.categoryIds,
    tagIds: t.tagIds,
    frequencies: t.frequencies,
    q: t.q.trim(),
    tab: (REPORT_TABS as readonly string[]).includes(tab) ? (tab as ReportTab) : "employees",
    view: (DASH_VIEWS as readonly string[]).includes(view) ? (view as DashView) : "table",
  };
}

/** Search params for the report export: the same filters and tab as on screen. */
export function exportSearch(q: DashboardQuery): string {
  const p = filterParams(q);
  // the dashboard's default range is this week, not all time: always say which one
  if (q.range === "all") p.set("range", "all");
  p.set("tab", q.tab);
  return p.toString();
}

function filterParams(q: DashboardQuery, omit: { range?: boolean; to_user?: boolean; cat?: boolean; tag?: boolean } = {}) {
  const p = new URLSearchParams();
  if (!omit.range && q.range !== "all") {
    p.set("range", q.range);
    if (q.range === "custom") {
      if (q.from) p.set("from", q.from);
      if (q.to) p.set("to", q.to);
    }
  }
  if (!omit.to_user && q.assigneeIds.length) p.set("to_user", q.assigneeIds.join(","));
  if (!omit.cat && q.categoryIds.length) p.set("cat", q.categoryIds.join(","));
  if (!omit.tag && q.tagIds.length) p.set("tag", q.tagIds.join(","));
  if (q.frequencies.length) p.set("freq", q.frequencies.join(","));
  if (q.q) p.set("q", q.q);
  return p;
}

// ------------------------------------------------------------------ score bands

export type ScoreBand = "good" | "fair" | "low" | "none";

/** Colour band for a score: 70–100 good (green), 40–69 fair (amber), 0–39 low (red). */
export function scoreBand(score: number | null): ScoreBand {
  if (score === null) return "none";
  if (score >= 70) return "good";
  if (score >= 40) return "fair";
  return "low";
}

export const pct = (n: number, total: number) => (total ? Math.round((100 * n) / total) : 0);

const NUM = new Intl.NumberFormat("en-IN");
/** Fixed locale so server and browser render the same digits. */
export const fmtNum = (n: number) => NUM.format(n);

// ------------------------------------------------------------------ links into the task lists

export type CountKey = "total" | "overdue" | "pending" | "inProgress" | "completed" | "inTime" | "delayed";

/** Which status tab of a task list a count opens. In time / delayed open the completed tab. */
const STATUS_PARAM: Record<CountKey, string | null> = {
  total: null,
  overdue: "overdue",
  pending: "pending",
  inProgress: "in_progress",
  completed: "completed",
  inTime: "completed",
  delayed: "completed",
};

export type LinkCtx = {
  q: DashboardQuery;
  meId: string;
  /** false when the user can't open All Tasks (task.view_all = none) */
  canViewAll: boolean;
  /** the selected range as inclusive dates (for clipping a month to the range) */
  bounds: { from: string | null; to: string | null };
};

function withStatus(path: string, p: URLSearchParams, count: CountKey) {
  const s = STATUS_PARAM[count];
  if (s) p.set("status", s);
  if (count === "inTime") p.set("timing", "in_time");
  if (count === "delayed") p.set("timing", "delayed");
  const qs = p.toString();
  return qs ? `${path}?${qs}` : path;
}

/** Link for a KPI card. */
export function summaryHref(ctx: LinkCtx, count: CountKey): string {
  return withStatus(ctx.canViewAll ? "/tasks/all" : "/tasks/my", filterParams(ctx.q), count);
}

const lastDayOfMonth = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};

/**
 * Link for a count in a report row: the matching task list with the same filters, narrowed to the
 * row. null when no task list can show exactly that set (e.g. "No category" or a group).
 */
export function rowHref(ctx: LinkCtx, tab: ReportTab, row: Pick<ReportRow, "key">, count: CountKey): string | null {
  const { q, meId, canViewAll } = ctx;
  const key = row.key;
  if (!key) {
    // the "No category" row
    if (tab !== "categories" && tab !== "mine") return null;
    const p = filterParams(q, { cat: true, ...(tab === "mine" ? { to_user: true } : {}) });
    p.set("cat", "none");
    return withStatus(tab === "mine" ? "/tasks/my" : canViewAll ? "/tasks/all" : "/tasks/my", p, count);
  }
  const broad = canViewAll ? "/tasks/all" : "/tasks/my";
  switch (tab) {
    case "employees":
    case "overdue": {
      const path = canViewAll ? "/tasks/all" : key === meId ? "/tasks/my" : "/tasks/delegated";
      const p = filterParams(q, { to_user: true });
      if (path !== "/tasks/my") p.set("to_user", key);
      return withStatus(path, p, count);
    }
    case "delegated": {
      const p = filterParams(q, { to_user: true });
      p.set("to_user", key);
      return withStatus("/tasks/delegated", p, count);
    }
    case "mine": {
      const p = filterParams(q, { cat: true, to_user: true });
      p.set("cat", key);
      return withStatus("/tasks/my", p, count);
    }
    case "categories": {
      const p = filterParams(q, { cat: true });
      p.set("cat", key);
      return withStatus(broad, p, count);
    }
    case "tags": {
      const p = filterParams(q, { tag: true });
      p.set("tag", key);
      return withStatus(broad, p, count);
    }
    case "daily":
    case "monthly": {
      let from = tab === "daily" ? key : `${key}-01`;
      let to = tab === "daily" ? key : lastDayOfMonth(key);
      if (ctx.bounds.from && ctx.bounds.from > from) from = ctx.bounds.from;
      if (ctx.bounds.to && ctx.bounds.to < to) to = ctx.bounds.to;
      const p = filterParams(q, { range: true });
      p.set("range", "custom");
      p.set("from", from);
      p.set("to", to);
      return withStatus(broad, p, count);
    }
    case "groups": {
      const p = filterParams(q);
      p.set("grp", key);
      return withStatus(broad, p, count);
    }
  }
}

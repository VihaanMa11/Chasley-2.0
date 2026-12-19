import { RANGE_PRESETS, type RangePreset } from "./time";
import { FREQUENCIES, PRIORITIES, type Frequency, type Priority } from "./types";

export const LAYOUTS = ["list", "kanban", "calendar"] as const;
export type Layout = (typeof LAYOUTS)[number];
export const GROUP_BYS = ["status", "frequency", "priority", "category", "assigner", "assignee"] as const;
export type GroupBy = (typeof GROUP_BYS)[number];
export const CAL_MODES = ["month", "week", "day"] as const;
export type CalMode = (typeof CAL_MODES)[number];
export const TABS = ["all", "overdue", "pending", "in_progress", "completed"] as const;
export type Tab = (typeof TABS)[number];

export type TaskQuery = {
  status: Tab;
  range: RangePreset;
  from?: string;
  to?: string;
  categoryIds: string[];
  /** only tasks without a category (cat=none) */
  noCategory: boolean;
  groupId?: string;
  /** completed tasks done by the due time, or after it */
  timing?: "in_time" | "delayed";
  assignerIds: string[];
  assigneeIds: string[];
  frequencies: Frequency[];
  priorities: Priority[];
  tagIds: string[];
  q: string;
  sort: "asc" | "desc";
  parentOnly: boolean;
  layout: Layout;
  groupBy: GroupBy;
  cal: CalMode;
  date?: string;
  /** how many rows the list/kanban loads ("Show more" raises it in steps of LIST_PAGE) */
  limit: number;
};

export const LIST_PAGE = 500;
export const LIST_MAX = 5000;

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const list = (v: string | string[] | undefined) =>
  one(v)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
const pick = <T extends string>(v: string, allowed: readonly T[], fallback: T): T =>
  (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const isId = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

export function parseTaskQuery(sp: SP, defaults: Partial<TaskQuery> = {}): TaskQuery {
  const from = one(sp.from);
  const to = one(sp.to);
  const date = one(sp.date);
  const group = one(sp.grp); // "group" is the kanban group-by
  const timing = one(sp.timing);
  return {
    status: pick(one(sp.status), TABS, defaults.status ?? "all"),
    range: pick(one(sp.range), RANGE_PRESETS, defaults.range ?? "all"),
    from: isDate(from) ? from : undefined,
    to: isDate(to) ? to : undefined,
    categoryIds: list(sp.cat).filter(isId),
    noCategory: list(sp.cat).includes("none"),
    groupId: isId(group) ? group : undefined,
    timing: timing === "in_time" || timing === "delayed" ? timing : undefined,
    assignerIds: list(sp.by).filter(isId),
    assigneeIds: list(sp.to_user).filter(isId),
    frequencies: list(sp.freq).filter((f): f is Frequency => (FREQUENCIES as readonly string[]).includes(f)),
    priorities: list(sp.pri).filter((p): p is Priority => (PRIORITIES as readonly string[]).includes(p)),
    tagIds: list(sp.tag).filter(isId),
    q: one(sp.q).slice(0, 200),
    sort: one(sp.sort) === "desc" ? "desc" : "asc",
    parentOnly: one(sp.parent) === "1",
    layout: pick(one(sp.layout), LAYOUTS, defaults.layout ?? "list"),
    groupBy: pick(one(sp.group), GROUP_BYS, "status"),
    cal: pick(one(sp.cal), CAL_MODES, "month"),
    date: isDate(date) ? date : undefined,
    limit: Math.min(LIST_MAX, Math.max(LIST_PAGE, Math.ceil((Number(one(sp.limit)) || LIST_PAGE) / LIST_PAGE) * LIST_PAGE)),
  };
}

/** Number of narrowing filters in effect (for the "Filters (3)" badge). */
export function activeFilterCount(q: TaskQuery): number {
  return (
    [q.categoryIds, q.assignerIds, q.assigneeIds, q.frequencies, q.priorities, q.tagIds].filter((a) => a.length).length +
    (q.noCategory ? 1 : 0) +
    (q.groupId ? 1 : 0) +
    (q.timing ? 1 : 0)
  );
}

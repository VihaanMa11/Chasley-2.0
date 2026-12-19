import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { DateTime } from "luxon";
import Papa from "papaparse";
import { db } from "@/db";
import { categories, memberships, tags, taskUpdates, tasks, users } from "@/db/schema";
import { can, scopeOf } from "@/lib/permissions";
import type { TaskQuery } from "@/lib/task-query";
import { rangeFor, zonedToUtc } from "@/lib/time";
import {
  FREQUENCY_LABEL,
  PRIORITY_LABEL,
  STATUS_LABEL,
  type Frequency,
  type Priority,
  type RepeatRule,
  type TaskStatus,
} from "@/lib/types";
import { ActionError, type Actor } from "./actor";
import { createCategory, createTag } from "./settings";
import { createTasks, filterConds, reminderFireAt, statusCond, visibilityCond } from "./tasks";

// =================================================================== CSV writing

/** One CSV cell: quoted when needed, and defused when a spreadsheet would read it as a formula. */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

/** A whole CSV file: UTF-8 byte-order mark (so Excel reads accents correctly) and CRLF line ends. */
export function toCsv(rows: unknown[][]): string {
  return `﻿${rows.map((r) => r.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

const fmtCsvDate = (d: Date | null | undefined, zone: string) =>
  d ? DateTime.fromJSDate(d).setZone(zone).toFormat("yyyy-LL-dd HH:mm") : "";

// =================================================================== import: headers

export type ImportField =
  | "title"
  | "description"
  | "assigneeEmail"
  | "assignee"
  | "due"
  | "dueTime"
  | "priority"
  | "category"
  | "tags"
  | "frequency";

export type ImportFieldDef = { key: ImportField; label: string; headers: string[]; note: string; required?: boolean };

/** Accepted column headers. Matching ignores case, spaces and punctuation ("Assigned To (Email)" = "assigned to email"). */
export const IMPORT_FIELDS: ImportFieldDef[] = [
  { key: "title", label: "Title", required: true, headers: ["Title", "Task Title", "Task Name", "Task"], note: "Up to 300 characters." },
  { key: "description", label: "Description", headers: ["Description", "Task Description", "Details", "Notes"], note: "Optional." },
  {
    key: "assigneeEmail",
    label: "Assignee email",
    required: true,
    headers: ["Assigned to email", "Assignee Email", "Assigned To Email", "Email", "Doer Email"],
    note: "Must belong to an active team member. Either this or “Assigned to” is needed.",
  },
  {
    key: "assignee",
    label: "Assigned to",
    headers: ["Assigned To", "Assignee", "Assigned To Name", "Doer"],
    note: "An email, or a member's full name when no one else has the same name.",
  },
  {
    key: "due",
    label: "Due date",
    required: true,
    headers: ["Due", "Due Date", "Target Date", "Deadline", "Due On", "Due Date Time", "Due Date & Time"],
    note: "YYYY-MM-DD, DD/MM/YYYY or DD-MM-YYYY, optionally followed by a time (18:30 or 6:30 PM).",
  },
  { key: "dueTime", label: "Due time", headers: ["Due Time", "Time", "Target Time"], note: "Used when the date has no time. Default 18:00." },
  { key: "priority", label: "Priority", headers: ["Priority"], note: "High, Medium or Low. Default High." },
  {
    key: "category",
    label: "Category",
    headers: ["Category", "Category Name"],
    note: "Matched by name. Missing categories are created if you can manage categories.",
  },
  { key: "tags", label: "Tags", headers: ["Tags", "Tag"], note: "Names separated by ; or , — matched like categories." },
  {
    key: "frequency",
    label: "Frequency",
    headers: ["Frequency", "Repeat", "Repeats", "Task Frequency"],
    note: "One time, Daily, Weekly, Monthly, Yearly, Periodically or Custom.",
  },
];

export const normalizeHeader = (h: string) =>
  h
    .replace(/^﻿/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

const HEADER_INDEX = new Map<string, ImportField>(
  IMPORT_FIELDS.flatMap((f) => f.headers.map((h) => [normalizeHeader(h), f.key] as const)),
);

export type HeaderMap = { columns: Partial<Record<ImportField, number[]>>; ignored: string[] };

export function mapHeaders(headers: string[]): HeaderMap {
  const columns: Partial<Record<ImportField, number[]>> = {};
  const ignored: string[] = [];
  headers.forEach((h, i) => {
    const key = HEADER_INDEX.get(normalizeHeader(h));
    if (key) (columns[key] ??= []).push(i);
    else if (h.trim()) ignored.push(h.trim());
  });
  return { columns, ignored };
}

/** Problems with the file as a whole (missing columns), or null. */
export function headerProblem(map: HeaderMap): string | null {
  const missing: string[] = [];
  if (!map.columns.title) missing.push("a title column (e.g. “Title”)");
  if (!map.columns.assigneeEmail && !map.columns.assignee) missing.push("an assignee column (e.g. “Assignee Email”)");
  if (!map.columns.due) missing.push("a due date column (e.g. “Due Date”)");
  return missing.length ? `The file needs ${missing.join(", ")}.` : null;
}

/** Undo the spreadsheet formula guard our own export adds ('=…), and trim. */
export function cleanCell(v: string | undefined | null): string {
  const s = (v ?? "").trim();
  return /^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s;
}

export function parseCsv(text: string): { headers: string[]; rows: string[][]; error?: string } {
  const res = Papa.parse<string[]>(text.replace(/^﻿/, ""), { skipEmptyLines: "greedy" });
  const all = res.data.filter((r) => Array.isArray(r) && r.some((c) => (c ?? "").trim() !== ""));
  if (!all.length) return { headers: [], rows: [], error: "The file is empty." };
  const fatal = res.errors.find((e) => e.code === "MissingQuotes");
  if (fatal) return { headers: [], rows: [], error: `Row ${(fatal.row ?? 0) + 1}: a quoted value isn't closed.` };
  const [headers, ...rows] = all;
  return { headers: headers.map((h) => (h ?? "").trim()), rows };
}

// =================================================================== import: values

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function monthFromName(s: string): number | null {
  const i = MONTHS.indexOf(s.slice(0, 3).toLowerCase());
  return i >= 0 ? i + 1 : null;
}

/** "18:30", "18:30:00", "6:30 PM", "6 pm", "0630" → "HH:MM"; null if it isn't a time. */
export function parseTime(raw: string): string | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!s) return null;
  let m = s.match(/^(\d{1,2})(?::(\d{2}))?(?::\d{2}(?:\.\d+)?)? ?([ap])\.?m\.?$/);
  if (m) {
    let h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    if (h < 1 || h > 12 || min > 59) return null;
    if (m[3] === "p" && h !== 12) h += 12;
    if (m[3] === "a" && h === 12) h = 0;
    return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  }
  m = s.match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/) ?? s.match(/^(\d{2})(\d{2})$/);
  if (m) {
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  }
  return null;
}

export type ParsedDue = { date: string; time: string | null } | { error: string };

/**
 * A due date (and maybe time) as people type it: YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY,
 * "18 Dec 2026" or "Dec 18, 2026", each optionally followed by a time. An ISO timestamp with
 * an offset (2026-12-18T12:30:00Z) is converted to the workspace zone.
 */
export function parseDue(raw: string, zone: string): ParsedDue {
  const s = cleanCell(raw);
  if (!s) return { error: "Add a due date." };

  if (/^\d{4}-\d{2}-\d{2}[T ]\d.*(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const dt = DateTime.fromISO(s.replace(" ", "T"), { setZone: true });
    if (dt.isValid) {
      const z = dt.setZone(zone);
      return { date: z.toISODate()!, time: z.toFormat("HH:mm") };
    }
  }

  let y: number, mo: number, d: number, rest: string;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T,]+(.*))?$/);
  if (m) [y, mo, d, rest] = [Number(m[1]), Number(m[2]), Number(m[3]), m[4] ?? ""];
  else if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T,]+(.*))?$/)))
    [d, mo, y, rest] = [Number(m[1]), Number(m[2]), Number(m[3]), m[4] ?? ""];
  else if ((m = s.match(/^(\d{1,2})[\s-]([A-Za-z]{3,9})\.?[\s,-]+(\d{4})(?:[ T,]+(.*))?$/)) && monthFromName(m[2]))
    [d, mo, y, rest] = [Number(m[1]), monthFromName(m[2])!, Number(m[3]), m[4] ?? ""];
  else if ((m = s.match(/^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})(?:[ T,]+(.*))?$/)) && monthFromName(m[1]))
    [mo, d, y, rest] = [monthFromName(m[1])!, Number(m[2]), Number(m[3]), m[4] ?? ""];
  else if (/^\d{1,2}[/.-]\d{1,2}[/.-]\d{2}\b/.test(s)) return { error: `Use a 4-digit year in “${s}”.` };
  else return { error: `“${s}” isn't a date we can read. Use YYYY-MM-DD or DD/MM/YYYY.` };

  const dt = DateTime.fromObject({ year: y, month: mo, day: d }, { zone });
  if (!dt.isValid || y < 2000 || y > 2100) return { error: `“${s}” isn't a valid date (day/month order is DD/MM/YYYY).` };
  let time: string | null = null;
  if (rest.trim()) {
    time = parseTime(rest);
    if (!time) return { error: `“${rest.trim()}” isn't a time we can read. Use 18:30 or 6:30 PM.` };
  }
  return { date: dt.toISODate()!, time };
}

/** Empty → undefined (use the default); unknown → null. */
export function parsePriority(raw: string): Priority | null | undefined {
  const s = cleanCell(raw).toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!s) return undefined;
  if (["high", "h", "urgent", "critical", "p1", "1"].includes(s)) return "high";
  if (["medium", "med", "m", "normal", "moderate", "p2", "2"].includes(s)) return "medium";
  if (["low", "l", "minor", "p3", "3"].includes(s)) return "low";
  return null;
}

/** Empty → "once"; unknown → null. */
export function parseFrequency(raw: string): Frequency | null {
  const s = cleanCell(raw).toLowerCase().replace(/[^a-z]/g, "");
  if (!s || ["once", "onetime", "none", "no", "single", "oneoff", "never"].includes(s)) return "once";
  if (["daily", "everyday", "day"].includes(s)) return "daily";
  if (["weekly", "week", "everyweek"].includes(s)) return "weekly";
  if (["monthly", "month", "everymonth"].includes(s)) return "monthly";
  if (["yearly", "annually", "annual", "year", "everyyear"].includes(s)) return "yearly";
  if (["periodic", "periodically"].includes(s)) return "periodic";
  if (s === "custom") return "custom";
  return null;
}

/** A repeat rule we can derive from the due date alone; null for one-off, periodic and custom. */
export function repeatRuleFor(freq: Frequency, date: string): RepeatRule | null {
  const d = DateTime.fromISO(date);
  if (!d.isValid) return null;
  switch (freq) {
    case "daily":
      return { kind: "daily" };
    case "weekly":
      return { kind: "weekly", weekdays: [d.weekday] };
    case "monthly":
      return { kind: "monthly", monthDates: [d.day] };
    case "yearly":
      return { kind: "yearly", month: d.month, day: d.day };
    default:
      return null;
  }
}

export function splitList(raw: string): string[] {
  const s = cleanCell(raw);
  if (!s) return [];
  const parts = s.split(s.includes(";") ? ";" : ",").map((p) => p.trim()).filter(Boolean);
  const seen = new Set<string>();
  return parts.filter((p) => !seen.has(p.toLowerCase()) && seen.add(p.toLowerCase()));
}

// =================================================================== import: rows

export type ImportLookups = {
  members: { id: string; name: string; email: string }[];
  categories: { id: string; name: string }[];
  tags: { id: string; name: string }[];
  /** may create missing categories and tags */
  canCreateLists: boolean;
  timezone: string;
  /** today in the workspace zone, YYYY-MM-DD */
  today: string;
  /** keys of tasks already in the workspace (see dupeKey) */
  existing: Set<string>;
};

export type ImportOptions = { makeRepeating: boolean; skipDuplicates: boolean };

export type ImportRow = {
  /** spreadsheet row number (the header is row 1) */
  row: number;
  title: string;
  description: string | null;
  assigneeId: string | null;
  assigneeLabel: string;
  dueDate: string | null;
  dueTime: string;
  priority: Priority;
  categoryId: string | null;
  categoryName: string | null;
  tagIds: string[];
  tagNames: string[];
  newCategory: string | null;
  newTags: string[];
  /** as written in the file */
  frequency: Frequency;
  repeat: RepeatRule | null;
  duplicate: boolean;
  errors: string[];
  warnings: string[];
};

export const DEFAULT_IMPORT_TIME = "18:00";
export const MAX_IMPORT_ROWS = 2000;

export const dupeKey = (title: string, assigneeId: string, dueAt: Date) =>
  `${title.trim().toLowerCase()}|${assigneeId}|${dueAt.toISOString()}`;

const collapse = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function validateRows(map: HeaderMap, rows: string[][], lk: ImportLookups, opts: ImportOptions): ImportRow[] {
  const get = (r: string[], f: ImportField) => {
    for (const i of map.columns[f] ?? []) {
      const v = cleanCell(r[i]);
      if (v) return v;
    }
    return "";
  };
  const byEmail = new Map(lk.members.map((m) => [m.email.toLowerCase(), m]));
  const catByName = new Map(lk.categories.map((c) => [collapse(c.name), c]));
  const tagByName = new Map(lk.tags.map((t) => [collapse(t.name), t]));
  const seen = new Map<string, number>(); // dupe key → first row in this file

  return rows.map((r, i): ImportRow => {
    const errors: string[] = [];
    const warnings: string[] = [];
    const rowNo = i + 2;

    const title = get(r, "title");
    if (!title) errors.push("Add a title.");
    else if (title.length > 300) errors.push("The title is longer than 300 characters.");
    const description = get(r, "description") || null;
    if (description && description.length > 10_000) errors.push("The description is longer than 10,000 characters.");

    // assignee: email column first, then "Assigned to" (an email or a unique full name)
    let assignee: { id: string; name: string; email: string } | undefined;
    const email = get(r, "assigneeEmail");
    const who = get(r, "assignee");
    if (email) {
      assignee = byEmail.get(email.toLowerCase());
      if (!assignee) errors.push(`No active team member has the email ${email}.`);
    } else if (who.includes("@")) {
      assignee = byEmail.get(who.toLowerCase());
      if (!assignee) errors.push(`No active team member has the email ${who}.`);
    } else if (who) {
      const matches = lk.members.filter((m) => collapse(m.name) === collapse(who));
      if (matches.length === 1) assignee = matches[0];
      else if (matches.length > 1) errors.push(`More than one member is called ${who}. Add an “Assignee Email” column.`);
      else errors.push(`No active team member is called ${who}. Add an “Assignee Email” column.`);
    } else errors.push("Say who the task is for (assignee email).");

    // due date and time
    let dueDate: string | null = null;
    let dueTime = DEFAULT_IMPORT_TIME;
    const due = parseDue(get(r, "due"), lk.timezone);
    if ("error" in due) errors.push(due.error);
    else {
      dueDate = due.date;
      const extraTime = get(r, "dueTime");
      if (due.time) dueTime = due.time;
      else if (extraTime) {
        const t = parseTime(extraTime);
        if (t) dueTime = t;
        else errors.push(`“${extraTime}” isn't a time we can read. Use 18:30 or 6:30 PM.`);
      }
    }

    const pRaw = get(r, "priority");
    const p = parsePriority(pRaw);
    if (p === null) errors.push(`Unknown priority “${pRaw}”. Use High, Medium or Low.`);
    const priority: Priority = p ?? "high";

    // category
    let categoryId: string | null = null;
    let newCategory: string | null = null;
    const catName = get(r, "category");
    if (catName) {
      const c = catByName.get(collapse(catName));
      if (c) categoryId = c.id;
      else if (catName.length > 60) errors.push("The category name is longer than 60 characters.");
      else if (lk.canCreateLists) {
        newCategory = catName;
        warnings.push(`New category “${catName}” will be created.`);
      } else errors.push(`There's no category called “${catName}”. Ask an admin to add it first.`);
    }

    // tags
    const tagNames = splitList(get(r, "tags"));
    const tagIds: string[] = [];
    const newTags: string[] = [];
    for (const name of tagNames) {
      const t = tagByName.get(collapse(name));
      if (t) tagIds.push(t.id);
      else if (name.length > 40) errors.push(`The tag “${name.slice(0, 20)}…” is longer than 40 characters.`);
      else if (lk.canCreateLists) newTags.push(name);
      else errors.push(`There's no tag called “${name}”. Ask an admin to add it first.`);
    }
    if (newTags.length) warnings.push(`New tag${newTags.length > 1 ? "s" : ""} ${newTags.map((t) => `“${t}”`).join(", ")} will be created.`);

    // frequency → a repeat rule only when asked and derivable from the date
    const fRaw = get(r, "frequency");
    const parsedFreq = parseFrequency(fRaw);
    const frequency: Frequency = parsedFreq ?? "once";
    let repeat: RepeatRule | null = null;
    if (parsedFreq === null) warnings.push(`Unknown frequency “${fRaw}”: imported as a one-time task.`);
    else if (frequency !== "once" && dueDate) {
      repeat = opts.makeRepeating ? repeatRuleFor(frequency, dueDate) : null;
      if (!repeat) warnings.push(`${FREQUENCY_LABEL[frequency]} in the file: imported as a one-time task.`);
      else if (dueDate < lk.today) {
        warnings.push(`Repeats ${FREQUENCY_LABEL[frequency].toLowerCase()}, starting today (the file's date has passed).`);
        dueDate = lk.today;
      }
    }

    // duplicates: same title, assignee and due time as an existing task or an earlier row
    let duplicate = false;
    if (!errors.length && assignee && dueDate && title) {
      const key = dupeKey(title, assignee.id, zonedToUtc(dueDate, dueTime, lk.timezone));
      if (lk.existing.has(key)) {
        duplicate = true;
        warnings.push(opts.skipDuplicates ? "Already in the workspace: will be skipped." : "Looks like a task that's already in the workspace.");
      } else if (seen.has(key)) {
        duplicate = true;
        warnings.push(opts.skipDuplicates ? `Same as row ${seen.get(key)}: will be skipped.` : `Same as row ${seen.get(key)}.`);
      } else seen.set(key, rowNo);
    }

    return {
      row: rowNo,
      title,
      description,
      assigneeId: assignee?.id ?? null,
      assigneeLabel: assignee ? `${assignee.name} <${assignee.email}>` : email || who,
      dueDate,
      dueTime,
      priority,
      categoryId,
      categoryName: catName || null,
      tagIds,
      tagNames,
      newCategory,
      newTags,
      frequency,
      repeat,
      duplicate,
      errors,
      warnings,
    };
  });
}

export const willImport = (r: ImportRow, opts: ImportOptions) => !r.errors.length && !(opts.skipDuplicates && r.duplicate);

// =================================================================== import: database side

function needImport(actor: Actor) {
  if (!can(actor, "task.import")) throw new ActionError("You don't have permission to import tasks.", "forbidden");
  if (!can(actor, "task.create")) throw new ActionError("You don't have permission to create tasks.", "forbidden");
}

async function loadLookups(actor: Actor): Promise<Omit<ImportLookups, "existing">> {
  const ws = actor.workspaceId;
  const [members, cats, tagRows] = await Promise.all([
    db
      .select({ id: users.id, first: users.firstName, last: users.lastName, email: users.email })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.workspaceId, ws), isNull(memberships.deletedAt), eq(memberships.status, "active"))),
    db
      .select({ id: categories.id, name: categories.name })
      .from(categories)
      .where(and(eq(categories.workspaceId, ws), isNull(categories.deletedAt))),
    db
      .select({ id: tags.id, name: tags.name })
      .from(tags)
      .where(and(eq(tags.workspaceId, ws), isNull(tags.deletedAt))),
  ]);
  return {
    members: members.map((m) => ({ id: m.id, name: `${m.first} ${m.last}`.trim(), email: m.email })),
    categories: cats,
    tags: tagRows,
    canCreateLists: can(actor, "customize.category"),
    timezone: actor.timezone,
    today: DateTime.now().setZone(actor.timezone).toISODate()!,
  };
}

async function existingKeys(actor: Actor, titles: string[]): Promise<Set<string>> {
  const lower = [...new Set(titles.map((t) => t.trim().toLowerCase()).filter(Boolean))];
  if (!lower.length) return new Set();
  const out = new Set<string>();
  for (let i = 0; i < lower.length; i += 500) {
    const rows = await db
      .select({ title: tasks.title, assigneeId: tasks.assigneeId, dueAt: tasks.dueAt })
      .from(tasks)
      .where(
        and(
          eq(tasks.workspaceId, actor.workspaceId),
          isNull(tasks.deletedAt),
          inArray(sql<string>`lower(${tasks.title})`, lower.slice(i, i + 500)),
        ),
      );
    for (const r of rows) out.add(dupeKey(r.title, r.assigneeId, r.dueAt));
  }
  return out;
}

export type ImportPreview = {
  matched: { label: string; columns: string[] }[];
  ignored: string[];
  rows: ImportRow[];
  ready: number;
  withErrors: number;
  duplicates: number;
};

async function prepare(actor: Actor, csv: string, opts: ImportOptions) {
  needImport(actor);
  const parsed = parseCsv(csv);
  if (parsed.error) throw new ActionError(parsed.error);
  if (!parsed.rows.length) throw new ActionError("The file has a header row but no tasks.");
  if (parsed.rows.length > MAX_IMPORT_ROWS)
    throw new ActionError(`The file has ${parsed.rows.length} rows. Import up to ${MAX_IMPORT_ROWS} at a time by splitting it.`);
  const map = mapHeaders(parsed.headers);
  const problem = headerProblem(map);
  if (problem) throw new ActionError(problem);
  const base = await loadLookups(actor);
  const titleCols = map.columns.title ?? [];
  const titles = parsed.rows.map((r) => titleCols.map((c) => cleanCell(r[c])).find(Boolean) ?? "");
  const lookups: ImportLookups = { ...base, existing: await existingKeys(actor, titles) };
  return { parsed, map, rows: validateRows(map, parsed.rows, lookups, opts) };
}

export async function previewImport(actor: Actor, csv: string, opts: ImportOptions): Promise<ImportPreview> {
  const { parsed, map, rows } = await prepare(actor, csv, opts);
  return {
    matched: IMPORT_FIELDS.filter((f) => map.columns[f.key]).map((f) => ({
      label: f.label,
      columns: map.columns[f.key]!.map((i) => parsed.headers[i]),
    })),
    ignored: map.ignored,
    rows,
    ready: rows.filter((r) => willImport(r, opts)).length,
    withErrors: rows.filter((r) => r.errors.length).length,
    duplicates: rows.filter((r) => !r.errors.length && r.duplicate).length,
  };
}

const NEW_LIST_COLORS = ["#0f766e", "#2563eb", "#7c3aed", "#c2410c", "#be185d", "#4d7c0f", "#0369a1", "#a16207"];

export type ImportResult = { created: number[]; skipped: number; failed: { row: number; error: string }[] };

/** Re-checks everything on the server, then creates each valid row with createTasks() as the importing user. */
export async function runImport(actor: Actor, csv: string, opts: ImportOptions): Promise<ImportResult> {
  const { rows } = await prepare(actor, csv, opts);
  const result: ImportResult = { created: [], skipped: 0, failed: [] };
  const newCats = new Map<string, string>();
  const newTagIds = new Map<string, string>();
  let colorIdx = 0;
  const now = Date.now();

  for (const r of rows) {
    if (!willImport(r, opts) || !r.assigneeId || !r.dueDate) {
      result.skipped++;
      continue;
    }
    try {
      let categoryId = r.categoryId;
      if (r.newCategory) {
        const k = collapse(r.newCategory);
        if (!newCats.has(k)) {
          const c = await createCategory(actor, { name: r.newCategory, color: NEW_LIST_COLORS[colorIdx++ % NEW_LIST_COLORS.length], parentId: null });
          newCats.set(k, c.id);
        }
        categoryId = newCats.get(k)!;
      }
      const tagIds = [...r.tagIds];
      for (const name of r.newTags) {
        const k = collapse(name);
        if (!newTagIds.has(k)) {
          const t = await createTag(actor, { name, color: NEW_LIST_COLORS[colorIdx++ % NEW_LIST_COLORS.length] });
          newTagIds.set(k, t.id);
        }
        tagIds.push(newTagIds.get(k)!);
      }
      const dueAt = zonedToUtc(r.dueDate, r.dueTime, actor.timezone);
      // default reminders, but none that would already have fired
      const reminders = r.repeat
        ? actor.settings.defaultReminders
        : actor.settings.defaultReminders.filter((rem) => reminderFireAt(dueAt, rem).getTime() > now);
      const created = await createTasks(actor, {
        title: r.title,
        description: r.description,
        assigneeIds: [r.assigneeId],
        dueDate: r.dueDate,
        dueTime: r.dueTime,
        priority: r.priority,
        categoryId,
        tagIds: [...new Set(tagIds)],
        reminders,
        repeat: r.repeat,
      }, { silent: true });
      result.created.push(...created.map((t) => t.seqNo));
    } catch (e) {
      if (!(e instanceof ActionError)) console.error(`import row ${r.row}`, e);
      result.failed.push({ row: r.row, error: e instanceof ActionError ? e.message : "Couldn't create this task." });
    }
  }
  return result;
}

/** A small example file in our own format. */
export function importTemplateCsv(example: { email: string; name: string; category?: string | null }, today: string): string {
  const d = DateTime.fromISO(today);
  return toCsv([
    ["Title", "Description", "Assignee Email", "Due Date", "Due Time", "Priority", "Category", "Tags", "Frequency"],
    ["Send monthly stock report", "Closing stock by warehouse", example.email, d.plus({ days: 3 }).toFormat("yyyy-LL-dd"), "17:00", "High", example.category ?? "", "", "One time"],
    ["Check petty cash", "", example.email, d.plus({ days: 1 }).toFormat("dd/LL/yyyy"), "10:30", "Medium", "", "", "Daily"],
  ]);
}

// =================================================================== export: tasks

export const EXPORT_VIEWS = ["my", "delegated", "subscribed", "all"] as const;
export type ExportView = (typeof EXPORT_VIEWS)[number];

/** task.export scope: "all" → no limit; "team" → tasks assigned to/by me or assigned to my team. */
function exportScopeCond(actor: Actor): SQL | undefined {
  const scope = scopeOf(actor, "task.export");
  if (scope === "all") return undefined;
  if (scope === "none") throw new ActionError("You don't have permission to export tasks.", "forbidden");
  const mine = [eq(tasks.assigneeId, actor.userId), eq(tasks.assignerId, actor.userId)];
  if (scope !== "assigned" && actor.teamIds.length) mine.push(inArray(tasks.assigneeId, actor.teamIds));
  return or(...mine);
}

function exportViewCond(actor: Actor, view: ExportView): SQL {
  switch (view) {
    case "my":
      return eq(tasks.assigneeId, actor.userId);
    case "delegated":
      return and(eq(tasks.assignerId, actor.userId), ne(tasks.assigneeId, actor.userId))!;
    case "subscribed":
      return sql`exists (select 1 from task_watchers w where w.task_id = ${tasks.id} and w.user_id = ${actor.userId})`;
    case "all":
      if (scopeOf(actor, "task.view_all") === "none") throw new ActionError("You can't see all tasks.", "forbidden");
      return visibilityCond(actor);
  }
}

export const EXPORT_TASK_HEADERS = [
  "Task no",
  "Title",
  "Description",
  "Status",
  "Overdue",
  "Priority",
  "Category",
  "Tags",
  "Assigned to",
  "Assigned to email",
  "Assigned by",
  "Due",
  "Completed at",
  "In time / Delayed",
  "Frequency",
  "Created",
];

export const MAX_EXPORT_ROWS = 50_000;

/** The rows a task list would show (same view, tab and filters), limited to what the export scope allows. */
export async function exportTasksCsv(actor: Actor, view: ExportView, q: TaskQuery): Promise<string> {
  const scope = exportScopeCond(actor);
  const assignee = alias(users, "assignee_u");
  const assigner = alias(users, "assigner_u");
  const rows = await db
    .select({
      seqNo: tasks.seqNo,
      title: tasks.title,
      description: tasks.description,
      status: tasks.status,
      priority: tasks.priority,
      frequency: tasks.frequency,
      dueAt: tasks.dueAt,
      completedAt: tasks.completedAt,
      createdAt: tasks.createdAt,
      category: categories.name,
      tags: sql<string | null>`(select string_agg(tg.name, '; ' order by tg.name) from task_tags tt join tags tg on tg.id = tt.tag_id where tt.task_id = ${tasks.id})`,
      assigneeName: sql<string>`trim(${assignee.firstName} || ' ' || ${assignee.lastName})`,
      assigneeEmail: assignee.email,
      assignerName: sql<string>`trim(${assigner.firstName} || ' ' || ${assigner.lastName})`,
    })
    .from(tasks)
    .innerJoin(assignee, eq(assignee.id, tasks.assigneeId))
    .innerJoin(assigner, eq(assigner.id, tasks.assignerId))
    .leftJoin(categories, eq(categories.id, tasks.categoryId))
    .where(and(...filterConds(actor, q), exportViewCond(actor, view), isNull(tasks.deletedAt), statusCond(q.status), scope))
    .orderBy(q.sort === "desc" ? desc(tasks.dueAt) : asc(tasks.dueAt), asc(tasks.seqNo))
    .limit(MAX_EXPORT_ROWS);

  const now = Date.now();
  const tz = actor.timezone;
  return toCsv([
    EXPORT_TASK_HEADERS,
    ...rows.map((t) => [
      `T-${t.seqNo}`,
      t.title,
      t.description ?? "",
      STATUS_LABEL[t.status as TaskStatus],
      t.status !== "completed" && t.dueAt.getTime() < now ? "Yes" : "No",
      PRIORITY_LABEL[t.priority as Priority],
      t.category ?? "",
      t.tags ?? "",
      t.assigneeName,
      t.assigneeEmail,
      t.assignerName,
      fmtCsvDate(t.dueAt, tz),
      fmtCsvDate(t.completedAt, tz),
      t.status === "completed" && t.completedAt ? (t.completedAt.getTime() <= t.dueAt.getTime() ? "In time" : "Delayed") : "",
      FREQUENCY_LABEL[t.frequency as Frequency],
      fmtCsvDate(t.createdAt, tz),
    ]),
  ]);
}

// =================================================================== export: task logs

const ACTION_LABEL: Record<string, string> = {
  created: "Created",
  edited: "Edited",
  status: "Status changed",
  comment: "Comment",
  reopened: "Re-opened",
  deleted: "Deleted",
  restored: "Restored",
  reassigned: "Reassigned",
};

export const EXPORT_LOG_HEADERS = ["Task no", "Title", "Action", "Status from", "Status to", "Comment", "By", "At"];

/** Task updates between two dates (inclusive, workspace time zone), limited by the export scope. */
export async function exportTaskLogsCsv(actor: Actor, from: string, to: string): Promise<string> {
  const scope = exportScopeCond(actor);
  if (to < from) throw new ActionError("The end date is before the start date.");
  const range = rangeFor("custom", actor.timezone, { from, to });
  if (!range.from || !range.to) throw new ActionError("Pick a valid date range.");
  const author = alias(users, "author_u");
  const rows = await db
    .select({
      seqNo: tasks.seqNo,
      title: tasks.title,
      kind: taskUpdates.kind,
      statusFrom: taskUpdates.statusFrom,
      statusTo: taskUpdates.statusTo,
      comment: taskUpdates.comment,
      meta: taskUpdates.meta,
      by: sql<string>`trim(${author.firstName} || ' ' || ${author.lastName})`,
      at: taskUpdates.createdAt,
    })
    .from(taskUpdates)
    .innerJoin(tasks, eq(tasks.id, taskUpdates.taskId))
    .innerJoin(author, eq(author.id, taskUpdates.authorId))
    .where(
      and(
        eq(taskUpdates.workspaceId, actor.workspaceId),
        eq(tasks.workspaceId, actor.workspaceId),
        gte(taskUpdates.createdAt, range.from),
        lt(taskUpdates.createdAt, range.to),
        scope,
      ),
    )
    .orderBy(asc(taskUpdates.createdAt))
    .limit(MAX_EXPORT_ROWS * 2);

  const status = (s: string | null) => (s ? STATUS_LABEL[s as TaskStatus] : "");
  return toCsv([
    EXPORT_LOG_HEADERS,
    ...rows.map((u) => {
      const changed = Array.isArray(u.meta?.changed) ? (u.meta.changed as string[]).join(", ") : "";
      return [
        `T-${u.seqNo}`,
        u.title,
        `${ACTION_LABEL[u.kind] ?? u.kind}${changed ? ` (${changed})` : ""}`,
        status(u.statusFrom),
        status(u.statusTo),
        u.comment ?? "",
        u.by,
        fmtCsvDate(u.at, actor.timezone),
      ];
    }),
  ]);
}

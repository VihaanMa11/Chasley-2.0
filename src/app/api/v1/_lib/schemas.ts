import { createHash } from "node:crypto";
import { DateTime } from "luxon";
import { z } from "zod";
import { PRIORITIES, STATUSES } from "@/lib/types";
import { reminderSchema, repeatRuleSchema } from "@/lib/validation";

/** API keys are stored as the hex SHA-256 of the key; the key itself is never stored. */
export const sha256Hex = (s: string) => createHash("sha256").update(s).digest("hex");

/** "12", "T-12", "t12" → 12; anything else → null. */
export function parseTaskNumber(raw: string | number | null | undefined): number | null {
  const m = /^(?:t-?)?(\d{1,9})$/i.exec(String(raw ?? "").trim());
  const n = m ? Number(m[1]) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((s) => DateTime.fromISO(s).isValid, "Not a real date");
const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour)");
const email = z.email().max(320).transform((s) => s.toLowerCase());
const taskNumber = z.union([z.number().int().positive(), z.string()]).transform((v, ctx) => {
  const n = parseTaskNumber(v);
  if (!n) {
    ctx.addIssue({ code: "custom", message: "Use a task number like 12 or T-12" });
    return z.NEVER;
  }
  return n;
});

export const LIST_STATUSES = ["overdue", "pending", "in_progress", "completed"] as const;

export const listQuerySchema = z.strictObject({
  status: z.enum(LIST_STATUSES).optional(),
  assignee: email.optional(),
  dueFrom: isoDate.optional(),
  dueTo: isoDate.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

export const createTaskSchema = z.strictObject({
  title: z.string().trim().min(1, "Give the task a title").max(300),
  description: z.string().max(10_000).nullish(),
  /** emails of active members; one task is created per assignee */
  assignees: z.array(email).min(1, "Choose who the task is for").max(200),
  /** emails of people to keep in the loop */
  watchers: z.array(email).max(200).default([]),
  /** YYYY-MM-DD in the workspace time zone (the start date when repeating); default today, or tomorrow after 17:00 */
  dueDate: isoDate.optional(),
  dueTime: hm.default("18:00"),
  priority: z.enum(PRIORITIES).default("high"),
  /** category name or id */
  category: z.string().trim().min(1).max(200).nullish(),
  /** tag names or ids */
  tags: z.array(z.string().trim().min(1).max(200)).max(50).default([]),
  checklist: z.array(z.string().trim().min(1).max(500)).max(100).default([]),
  /** default: the workspace's default reminders */
  reminders: z.array(reminderSchema).max(10).optional(),
  repeat: repeatRuleSchema.nullish(),
  endDate: isoDate.nullish(),
  groupId: z.uuid().nullish(),
  /** parent task number, to create a sub task */
  parent: taskNumber.nullish(),
  links: z
    .array(z.strictObject({ name: z.string().trim().min(1).max(300), url: z.url({ protocol: /^https?$/ }).max(2000) }))
    .max(20)
    .default([]),
});
export type CreateTaskBody = z.output<typeof createTaskSchema>;

export const statusBodySchema = z.strictObject({
  status: z.enum(STATUSES),
  comment: z.string().trim().max(10_000).nullish(),
});

export const commentBodySchema = z.strictObject({
  comment: z.string().trim().min(1, "Write a comment").max(10_000),
});

/** The create form's default due date: today, or tomorrow once it is 17:00 or later. */
export function defaultDueDate(zone: string, now = new Date()): string {
  const local = DateTime.fromJSDate(now, { zone });
  return (local.hour >= 17 ? local.plus({ days: 1 }) : local).toISODate()!;
}

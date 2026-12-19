import { z } from "zod";
import { CHANNELS, PRIORITIES, STATUSES } from "./types";

const uuid = z.uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date");
const hm = z.string().regex(/^\d{2}:\d{2}$/, "Use a valid time");
const weekdays = z.array(z.number().int().min(1).max(7));

export const repeatRuleSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("daily"), skipOffDays: z.boolean().optional() }),
  z.object({ kind: z.literal("weekly"), weekdays: weekdays.min(1, "Pick at least one weekday"), skipOffDays: z.boolean().optional() }),
  z.object({
    kind: z.literal("monthly"),
    monthDates: z.array(z.number().int().min(1).max(31)).min(1, "Pick at least one date"),
    skipOffDays: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("yearly"),
    month: z.number().int().min(1).max(12),
    day: z.number().int().min(1).max(31),
    skipOffDays: z.boolean().optional(),
  }),
  z.object({ kind: z.literal("periodic"), intervalDays: z.number().int().min(1).max(365), skipOffDays: z.boolean().optional() }),
  z.object({
    kind: z.literal("custom"),
    every: z.enum(["week", "month"]),
    interval: z.number().int().min(1).max(52).optional(),
    nthWeeks: z.array(z.number().int().min(1).max(5)).optional(),
    weekdays: weekdays.min(1, "Pick at least one weekday"),
    skipOffDays: z.boolean().optional(),
  }),
]);

export const reminderSchema = z.object({
  channel: z.enum(CHANNELS),
  amount: z.number().int().min(0).max(1000),
  unit: z.enum(["minutes", "hours", "days"]),
  direction: z.enum(["before", "after"]),
});

export const attachmentSchema = z.object({
  kind: z.enum(["file", "image", "link", "voice"]),
  name: z.string().trim().min(1).max(300),
  url: z.url().max(2000).nullish(),
  storageKey: z
    .string()
    .regex(/^[a-zA-Z0-9/_.-]+$/)
    .max(300)
    .nullish(),
  mime: z.string().max(200).nullish(),
  size: z.number().int().nonnegative().nullish(),
});

export const taskInputSchema = z.object({
  title: z.string().trim().min(1, "Give the task a title").max(300),
  description: z.string().max(10_000).nullish(),
  assigneeIds: z.array(uuid).min(1, "Choose who the task is for").max(200),
  dueDate: isoDate,
  dueTime: hm,
  priority: z.enum(PRIORITIES),
  categoryId: uuid.nullish(),
  watcherIds: z.array(uuid).max(200).default([]),
  tagIds: z.array(uuid).max(50).default([]),
  checklist: z.array(z.string().max(500)).max(100).default([]),
  reminders: z.array(reminderSchema).max(10).default([]),
  repeat: repeatRuleSchema.nullish(),
  endDate: isoDate.nullish(),
  groupId: uuid.nullish(),
  parentTaskId: uuid.nullish(),
  attachments: z.array(attachmentSchema).max(20).default([]),
});
export type TaskInputValues = z.input<typeof taskInputSchema>;

export const taskPatchSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  description: z.string().max(10_000).nullish(),
  assigneeId: uuid.optional(),
  dueDate: isoDate.optional(),
  dueTime: hm.optional(),
  priority: z.enum(PRIORITIES).optional(),
  categoryId: uuid.nullish(),
  watcherIds: z.array(uuid).max(200).optional(),
  tagIds: z.array(uuid).max(50).optional(),
  groupId: uuid.nullish(),
  reminders: z.array(reminderSchema).max(10).optional(),
  applyToSeries: z.boolean().optional(),
});

export const updateExtrasSchema = z.object({
  comment: z.string().max(10_000).nullish(),
  mentionIds: z.array(uuid).max(50).default([]),
  attachments: z.array(attachmentSchema).max(20).default([]),
});

export const statusSchema = z.enum(STATUSES);

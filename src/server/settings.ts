import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import { IANAZone } from "luxon";
import { z } from "zod";
import { db } from "@/db";
import { apiKeys, categories, deliveries, holidays, tags, webhooks, workspaces } from "@/db/schema";
import { can } from "@/lib/permissions";
import { CHANNELS, FREQUENCIES, NOTIFY_EVENTS, type NotifyEvent, type WorkspaceSettings } from "@/lib/types";
import { reminderSchema } from "@/lib/validation";
import { ActionError, type Actor } from "./actor";
import { whatsappProvider } from "./channels/whatsapp";
import type { Q } from "./notify";

// ------------------------------------------------------------------ shared bits

export const TEAM_SIZES = ["1-10", "11-25", "26-50", "51-100", "101-250", "251-500", "500+"] as const;
export const WEBHOOK_EVENTS = NOTIFY_EVENTS.filter((e) => e !== "daily_pending") as Exclude<NotifyEvent, "daily_pending">[];

const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a valid time");
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date");

/** zod parse that reports the first problem as a plain sentence (no field path) for the UI. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) throw new ActionError(r.error.issues[0]?.message ?? "Check the form and try again.");
  return r.data;
}

function need(actor: Actor, key: string, message: string) {
  if (!can(actor, key)) throw new ActionError(message, "forbidden");
}

/**
 * Merge top-level keys into workspaces.settings without touching the others.
 * The jsonb `||` runs in the database, so a concurrent save of other keys
 * (e.g. the role/permission matrix) is never overwritten.
 */
async function mergeSettings(q: Q, workspaceId: string, patch: Partial<WorkspaceSettings>) {
  const safe: Partial<WorkspaceSettings> = { ...patch };
  delete safe.permissions; // owned by the roles screen
  if (!Object.keys(safe).length) return;
  await q
    .update(workspaces)
    .set({ settings: sql`coalesce(${workspaces.settings}, '{}'::jsonb) || ${JSON.stringify(safe)}::jsonb` })
    .where(eq(workspaces.id, workspaceId));
}

const isUniqueViolation = (e: unknown) =>
  !!e && typeof e === "object" && ((e as { code?: string }).code === "23505" || (e as { cause?: { code?: string } }).cause?.code === "23505");

// ------------------------------------------------------------------ general

export const generalSchema = z.object({
  name: z.string().trim().min(1, "Enter the company name").max(120),
  industry: z.string().trim().max(80).nullish(),
  teamSize: z.enum(TEAM_SIZES).nullish(),
  timezone: z.string().refine((tz) => IANAZone.isValidZone(tz), "Pick a time zone"),
  weeklyOffs: z
    .array(z.number().int().min(1).max(7))
    .max(6, "Leave at least one working day")
    .transform((a) => [...new Set(a)].sort()),
  remarksRequired: z.boolean(),
  attachmentRequired: z.boolean(),
  imageRequired: z.boolean(),
});
export type GeneralInput = z.input<typeof generalSchema>;

export async function saveGeneralSettings(actor: Actor, input: z.output<typeof generalSchema>) {
  need(actor, "customize.settings", "Only people who manage settings can change this.");
  await db.transaction(async (tx) => {
    await tx
      .update(workspaces)
      .set({
        name: input.name,
        industry: input.industry || null,
        teamSize: input.teamSize || null,
        timezone: input.timezone,
        weeklyOffs: input.weeklyOffs,
      })
      .where(eq(workspaces.id, actor.workspaceId));
    await mergeSettings(tx, actor.workspaceId, {
      remarksRequired: input.remarksRequired,
      attachmentRequired: input.attachmentRequired,
      imageRequired: input.imageRequired,
    });
  });
}

// ------------------------------------------------------------------ notifications

const eventFrequencies = z.record(z.enum(NOTIFY_EVENTS), z.array(z.enum(FREQUENCIES)).max(FREQUENCIES.length));

export const notificationSettingsSchema = z
  .object({
    notifyEmail: z.boolean(),
    notifyWhatsapp: z.boolean(),
    notifyPush: z.boolean(),
    morningReminderEnabled: z.boolean(),
    morningReminderTime: hm,
    dailyReportEnabled: z.boolean(),
    dailyReportTime: hm,
    defaultReminders: z.array(reminderSchema).max(10),
    channelMatrix: z.record(z.enum(NOTIFY_EVENTS), z.array(z.enum(CHANNELS)).max(CHANNELS.length)),
    frequencyMatrix: z.object({ admin: eventFrequencies, manager: eventFrequencies, member: eventFrequencies }),
    whatsapp: z.object({
      phoneNumberId: z.string().trim().max(40).regex(/^\d*$/, "The phone number ID is digits only"),
      templateName: z
        .string()
        .trim()
        .max(512)
        .regex(/^[a-z0-9_]*$/, "Template names use lower-case letters, digits and underscores"),
      templateLang: z
        .string()
        .trim()
        .max(15)
        .regex(/^([a-z]{2,3}(_[A-Z]{2})?)?$/, "Use a language code such as en or en_US"),
    }),
  })
  // Meta needs its phone number ID and template; XpertApi is set up in the environment instead
  .refine((s) => !s.notifyWhatsapp || whatsappProvider() !== "meta" || s.whatsapp.phoneNumberId, {
    message: "Add the WhatsApp phone number ID, or switch WhatsApp off.",
    path: ["whatsapp", "phoneNumberId"],
  })
  .refine((s) => !s.notifyWhatsapp || whatsappProvider() !== "meta" || s.whatsapp.templateName, {
    message: "Add the WhatsApp template name, or switch WhatsApp off.",
    path: ["whatsapp", "templateName"],
  });

export async function saveNotificationSettings(actor: Actor, input: z.output<typeof notificationSettingsSchema>) {
  need(actor, "customize.settings", "Only people who manage settings can change this.");
  const dedupe = <T>(a: T[]) => [...new Set(a)];
  const wa = input.whatsapp;
  await mergeSettings(db, actor.workspaceId, {
    notifyEmail: input.notifyEmail,
    notifyWhatsapp: input.notifyWhatsapp,
    notifyPush: input.notifyPush,
    morningReminderEnabled: input.morningReminderEnabled,
    morningReminderTime: input.morningReminderTime,
    dailyReportEnabled: input.dailyReportEnabled,
    dailyReportTime: input.dailyReportTime,
    defaultReminders: input.defaultReminders,
    channelMatrix: Object.fromEntries(
      NOTIFY_EVENTS.map((e) => [e, dedupe(input.channelMatrix[e])]),
    ) as WorkspaceSettings["channelMatrix"],
    frequencyMatrix: Object.fromEntries(
      (["admin", "manager", "member"] as const).map((r) => [
        r,
        Object.fromEntries(NOTIFY_EVENTS.map((e) => [e, dedupe(input.frequencyMatrix[r][e])])),
      ]),
    ) as WorkspaceSettings["frequencyMatrix"],
    whatsapp:
      wa.phoneNumberId || wa.templateName || wa.templateLang
        ? { phoneNumberId: wa.phoneNumberId, templateName: wa.templateName, templateLang: wa.templateLang || "en" }
        : null,
  });
}

// ------------------------------------------------------------------ categories

export const categorySchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(60, "Keep the name under 60 characters"),
  color,
  parentId: z.uuid().nullish(),
});

const needCategory = (actor: Actor) => need(actor, "customize.category", "You can't manage categories and tags.");

async function liveCategories(q: Q, workspaceId: string) {
  return q
    .select({ id: categories.id, name: categories.name, parentId: categories.parentId, sortOrder: categories.sortOrder })
    .from(categories)
    .where(and(eq(categories.workspaceId, workspaceId), isNull(categories.deletedAt)))
    .orderBy(asc(categories.sortOrder), asc(categories.name));
}

function checkCategory(
  all: { id: string; name: string; parentId: string | null }[],
  input: { name: string; parentId?: string | null },
  selfId?: string,
) {
  const lower = input.name.toLowerCase();
  if (all.some((c) => c.id !== selfId && c.name.toLowerCase() === lower))
    throw new ActionError(`There's already a category called “${input.name}”.`);
  if (!input.parentId) return;
  if (input.parentId === selfId) throw new ActionError("A category can't be its own parent.");
  const byId = new Map(all.map((c) => [c.id, c]));
  if (!byId.has(input.parentId)) throw new ActionError("That parent category no longer exists.");
  // walk up from the new parent: reaching this category would make a loop
  for (let p = byId.get(input.parentId), guard = 0; p && guard < 100; p = p.parentId ? byId.get(p.parentId) : undefined, guard++)
    if (p.id === selfId) throw new ActionError("A category can't sit under one of its own sub-categories.");
}

export async function createCategory(actor: Actor, input: z.output<typeof categorySchema>) {
  needCategory(actor);
  return db.transaction(async (tx) => {
    const all = await liveCategories(tx, actor.workspaceId);
    checkCategory(all, input);
    const max = all.reduce((m, c) => Math.max(m, c.sortOrder), -1);
    const [row] = await tx
      .insert(categories)
      .values({ workspaceId: actor.workspaceId, name: input.name, color: input.color, parentId: input.parentId ?? null, sortOrder: max + 1 })
      .returning({ id: categories.id, name: categories.name });
    return row;
  });
}

export async function updateCategory(actor: Actor, id: string, input: z.output<typeof categorySchema>) {
  needCategory(actor);
  await db.transaction(async (tx) => {
    const all = await liveCategories(tx, actor.workspaceId);
    if (!all.some((c) => c.id === id)) throw new ActionError("Category not found.", "not_found");
    checkCategory(all, input, id);
    await tx
      .update(categories)
      .set({ name: input.name, color: input.color, parentId: input.parentId ?? null })
      .where(and(eq(categories.id, id), eq(categories.workspaceId, actor.workspaceId)));
  });
}

/** Swap a category with its neighbour in the shared list order (and tidy the numbers to 0…n-1). */
export async function moveCategory(actor: Actor, id: string, dir: "up" | "down") {
  needCategory(actor);
  await db.transaction(async (tx) => {
    const all = await liveCategories(tx, actor.workspaceId);
    const i = all.findIndex((c) => c.id === id);
    if (i < 0) throw new ActionError("Category not found.", "not_found");
    const j = dir === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= all.length) return;
    [all[i], all[j]] = [all[j], all[i]];
    for (const [n, c] of all.entries())
      if (c.sortOrder !== n) await tx.update(categories).set({ sortOrder: n }).where(eq(categories.id, c.id));
  });
}

export async function deleteCategory(actor: Actor, id: string) {
  needCategory(actor);
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(categories)
      .set({ deletedAt: new Date() })
      .where(and(eq(categories.id, id), eq(categories.workspaceId, actor.workspaceId), isNull(categories.deletedAt)))
      .returning({ id: categories.id });
    if (!row) throw new ActionError("Category not found.", "not_found");
    // sub-categories move up to the top level
    await tx
      .update(categories)
      .set({ parentId: null })
      .where(and(eq(categories.parentId, id), eq(categories.workspaceId, actor.workspaceId)));
  });
}

// ------------------------------------------------------------------ tags

export const tagSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(40, "Keep the name under 40 characters"),
  color,
});

async function assertTagNameFree(q: Q, workspaceId: string, name: string, selfId?: string) {
  const [dupe] = await q
    .select({ id: tags.id })
    .from(tags)
    .where(
      and(
        eq(tags.workspaceId, workspaceId),
        isNull(tags.deletedAt),
        sql`lower(${tags.name}) = lower(${name})`,
        selfId ? ne(tags.id, selfId) : undefined,
      ),
    );
  if (dupe) throw new ActionError(`There's already a tag called “${name}”.`);
}

export async function createTag(actor: Actor, input: z.output<typeof tagSchema>) {
  needCategory(actor);
  await assertTagNameFree(db, actor.workspaceId, input.name);
  const [row] = await db
    .insert(tags)
    .values({ workspaceId: actor.workspaceId, name: input.name, color: input.color })
    .returning({ id: tags.id, name: tags.name });
  return row;
}

export async function updateTag(actor: Actor, id: string, input: z.output<typeof tagSchema>) {
  needCategory(actor);
  await assertTagNameFree(db, actor.workspaceId, input.name, id);
  const [row] = await db
    .update(tags)
    .set({ name: input.name, color: input.color })
    .where(and(eq(tags.id, id), eq(tags.workspaceId, actor.workspaceId), isNull(tags.deletedAt)))
    .returning({ id: tags.id });
  if (!row) throw new ActionError("Tag not found.", "not_found");
}

export async function deleteTag(actor: Actor, id: string) {
  needCategory(actor);
  const [row] = await db
    .update(tags)
    .set({ deletedAt: new Date() })
    .where(and(eq(tags.id, id), eq(tags.workspaceId, actor.workspaceId), isNull(tags.deletedAt)))
    .returning({ id: tags.id });
  if (!row) throw new ActionError("Tag not found.", "not_found");
}

// ------------------------------------------------------------------ holidays

export const holidaySchema = z.object({
  name: z.string().trim().min(1, "Name the holiday").max(80),
  date: isoDate.refine((d) => {
    const y = Number(d.slice(0, 4));
    return y >= 2000 && y <= 2100 && !Number.isNaN(new Date(`${d}T00:00:00Z`).getTime());
  }, "Use a valid date"),
});

export async function addHoliday(actor: Actor, input: z.output<typeof holidaySchema>) {
  need(actor, "customize.settings", "Only people who manage settings can add holidays.");
  try {
    await db.insert(holidays).values({ workspaceId: actor.workspaceId, name: input.name, date: input.date });
  } catch (e) {
    if (isUniqueViolation(e)) throw new ActionError("There's already a holiday on that date.");
    throw e;
  }
}

export async function deleteHoliday(actor: Actor, id: string) {
  need(actor, "customize.settings", "Only people who manage settings can remove holidays.");
  const [row] = await db
    .delete(holidays)
    .where(and(eq(holidays.id, id), eq(holidays.workspaceId, actor.workspaceId)))
    .returning({ id: holidays.id });
  if (!row) throw new ActionError("Holiday not found.", "not_found");
}

// ------------------------------------------------------------------ webhooks

const needIntegrations = (actor: Actor) => need(actor, "customize.integrations", "You can't manage integrations.");

/** https only, except when the app itself runs on http://localhost (development). */
export function webhookUrlProblem(url: string, appUrl: string = process.env.APP_URL ?? ""): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "Enter a full URL, like https://example.com/hooks/tasks";
  }
  if (u.protocol === "https:") return null;
  const localApp = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(appUrl);
  if (u.protocol === "http:" && localApp) return null;
  return "Use an https:// address.";
}

export const webhookSchema = z
  .object({
    name: z.string().trim().min(1, "Name the webhook").max(80),
    url: z.string().trim().min(1, "Enter the URL").max(2000),
    events: z.array(z.enum(WEBHOOK_EVENTS as [string, ...string[]])).min(1, "Pick at least one event"),
    active: z.boolean(),
  })
  .superRefine((v, ctx) => {
    const p = webhookUrlProblem(v.url);
    if (p) ctx.addIssue({ code: "custom", message: p, path: ["url"] });
  });

const newSecret = () => randomBytes(32).toString("hex");

export async function createWebhook(actor: Actor, input: z.output<typeof webhookSchema>) {
  needIntegrations(actor);
  const secret = newSecret();
  const [row] = await db
    .insert(webhooks)
    .values({ workspaceId: actor.workspaceId, name: input.name, url: input.url, events: [...new Set(input.events)], active: input.active, secret })
    .returning({ id: webhooks.id });
  return { id: row.id, secret };
}

export async function updateWebhook(actor: Actor, id: string, input: z.output<typeof webhookSchema>) {
  needIntegrations(actor);
  const [row] = await db
    .update(webhooks)
    .set({ name: input.name, url: input.url, events: [...new Set(input.events)], active: input.active })
    .where(and(eq(webhooks.id, id), eq(webhooks.workspaceId, actor.workspaceId)))
    .returning({ id: webhooks.id });
  if (!row) throw new ActionError("Webhook not found.", "not_found");
}

export async function setWebhookActive(actor: Actor, id: string, active: boolean) {
  needIntegrations(actor);
  const [row] = await db
    .update(webhooks)
    .set({ active })
    .where(and(eq(webhooks.id, id), eq(webhooks.workspaceId, actor.workspaceId)))
    .returning({ id: webhooks.id });
  if (!row) throw new ActionError("Webhook not found.", "not_found");
}

export async function rotateWebhookSecret(actor: Actor, id: string) {
  needIntegrations(actor);
  const secret = newSecret();
  const [row] = await db
    .update(webhooks)
    .set({ secret })
    .where(and(eq(webhooks.id, id), eq(webhooks.workspaceId, actor.workspaceId)))
    .returning({ id: webhooks.id });
  if (!row) throw new ActionError("Webhook not found.", "not_found");
  return { secret };
}

export async function deleteWebhook(actor: Actor, id: string) {
  needIntegrations(actor);
  const [row] = await db
    .delete(webhooks)
    .where(and(eq(webhooks.id, id), eq(webhooks.workspaceId, actor.workspaceId)))
    .returning({ id: webhooks.id });
  if (!row) throw new ActionError("Webhook not found.", "not_found");
}

/** Queue a test delivery; the worker signs and sends it like any other event. */
export async function queueWebhookTest(actor: Actor, id: string) {
  needIntegrations(actor);
  const [hook] = await db
    .select({ id: webhooks.id })
    .from(webhooks)
    .where(and(eq(webhooks.id, id), eq(webhooks.workspaceId, actor.workspaceId)));
  if (!hook) throw new ActionError("Webhook not found.", "not_found");
  await db.insert(deliveries).values({
    workspaceId: actor.workspaceId,
    userId: null,
    channel: "webhook",
    event: "test",
    payload: { webhookId: hook.id, body: { event: "test", occurredAt: new Date().toISOString() } },
  });
}

// ------------------------------------------------------------------ API keys

export const apiKeySchema = z.object({ name: z.string().trim().min(1, "Name the key").max(80) });

export const hashApiKey = (key: string) => createHash("sha256").update(key).digest("hex");

export async function createApiKey(actor: Actor, input: z.output<typeof apiKeySchema>) {
  needIntegrations(actor);
  const key = `tt_${randomBytes(32).toString("base64url")}`;
  const [row] = await db
    .insert(apiKeys)
    .values({
      workspaceId: actor.workspaceId,
      name: input.name,
      prefix: key.slice(0, 8),
      keyHash: hashApiKey(key),
      createdBy: actor.userId,
    })
    .returning({ id: apiKeys.id });
  return { id: row.id, key };
}

export async function revokeApiKey(actor: Actor, id: string) {
  needIntegrations(actor);
  const [row] = await db
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.id, id), eq(apiKeys.workspaceId, actor.workspaceId), isNull(apiKeys.revokedAt)))
    .returning({ id: apiKeys.id });
  if (!row) throw new ActionError("That key is already revoked or doesn't exist.", "not_found");
}

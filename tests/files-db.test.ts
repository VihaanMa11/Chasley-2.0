/**
 * Who may open an uploaded file (canOpenFile), against a real Postgres (the dev DB from .env).
 * Everything happens in a throwaway workspace that is deleted afterwards.
 * Skipped when no DATABASE_URL is available.
 */
import { existsSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

if (!process.env.DATABASE_URL && existsSync(".env")) process.loadEnvFile(".env");
// .env may hold real XpertApi and SMTP credentials: tests must never send real messages
for (const k of ["XPERTAPI_API_KEY", "XPERTAPI_USER_ID", "XPERTAPI_SESSION", "WHATSAPP_PROVIDER", "WHATSAPP_TOKEN", "SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"])
  delete process.env[k];
const hasDb = !!process.env.DATABASE_URL;
const suite = hasDb ? describe : describe.skip;

suite("opening uploaded files (database)", { timeout: 30_000 }, async () => {
  if (!hasDb) return;
  const { db } = await import("@/db");
  const s = await import("@/db/schema");
  const { eq, inArray } = await import("drizzle-orm");
  const { canOpenFile, insertTaskFromTemplate } = await import("@/server/tasks");
  const { actorForUser } = await import("@/server/actor-db");
  type Template = import("@/lib/types").SeriesTemplate;

  const tag = randomBytes(4).toString("hex");
  let wsId = "";
  const u = { admin: "", lead: "", doer: "", watcher: "", outsider: "" };
  const key = () => `${wsId}/2026/12/${randomUUID()}.png`;

  async function taskWithFile(storageKey: string, over: Partial<Template> = {}) {
    const tpl: Template = {
      title: `File test ${tag}`,
      description: null,
      priority: "medium",
      categoryId: null,
      assignerId: u.admin,
      assigneeId: u.doer,
      watcherIds: [],
      tagIds: [],
      checklist: [],
      reminders: [],
      groupId: null,
      parentTaskId: null,
      attachments: [{ kind: "image", name: "photo.png", storageKey, mime: "image/png", size: 10 }],
      ...over,
    };
    return insertTaskFromTemplate(db, wsId, tpl, { dueAt: new Date(), frequency: "once", authorId: u.admin });
  }

  async function opens(who: keyof typeof u, storageKey: string) {
    const actor = await actorForUser(wsId, u[who]);
    if (!actor) throw new Error(`${who} is not an active member`);
    return canOpenFile(actor, storageKey);
  }

  beforeAll(async () => {
    const [ws] = await db.insert(s.workspaces).values({ name: `File test ${tag}`, timezone: "Asia/Kolkata" }).returning();
    wsId = ws.id;
    const names = Object.keys(u) as (keyof typeof u)[];
    const people = await db
      .insert(s.users)
      .values(names.map((n) => ({ email: `file-test-${n}-${tag}@example.test`, firstName: n, lastName: "Test" })))
      .returning();
    names.forEach((n, i) => (u[n] = people[i].id));
    await db.insert(s.memberships).values([
      { workspaceId: wsId, userId: u.admin, role: "admin" },
      { workspaceId: wsId, userId: u.lead, role: "manager" },
      { workspaceId: wsId, userId: u.doer, role: "member", reportsTo: u.lead },
      { workspaceId: wsId, userId: u.watcher, role: "member" },
      { workspaceId: wsId, userId: u.outsider, role: "member" },
    ]);
  });

  afterAll(async () => {
    if (wsId) await db.delete(s.workspaces).where(eq(s.workspaces.id, wsId));
    const ids = Object.values(u).filter(Boolean);
    if (ids.length) await db.delete(s.users).where(inArray(s.users.id, ids));
    await db.$client.end({ timeout: 5 });
  });

  it("opens a task's file only for people who can see the task", async () => {
    const k = key();
    await taskWithFile(k, { watcherIds: [u.watcher] });
    expect(await opens("doer", k)).toBe(true); // assignee
    expect(await opens("admin", k)).toBe(true); // assigner, and sees every task
    expect(await opens("lead", k)).toBe(true); // the assignee reports to them
    expect(await opens("watcher", k)).toBe(true); // in the loop
    expect(await opens("outsider", k)).toBe(false);
  });

  it("opens a file on several tasks for anyone who can see one of them", async () => {
    const k = key();
    await taskWithFile(k);
    expect(await opens("outsider", k)).toBe(false);
    await taskWithFile(k, { assigneeId: u.outsider });
    expect(await opens("outsider", k)).toBe(true);
  });

  it("opens other workspace files for every member, and nothing from another workspace", async () => {
    expect(await opens("outsider", key())).toBe(true); // e.g. a profile photo or an upload not saved yet
    expect(await opens("admin", `${randomUUID()}/2026/12/${randomUUID()}.png`)).toBe(false);
  });
});

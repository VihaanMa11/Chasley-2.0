/**
 * Task files on WhatsApp through XpertApi, against a real Postgres (the dev DB from .env):
 * which files are queued with which events, for whom, and how the worker uploads them.
 * XpertApi itself is faked: nothing leaves this machine. Everything happens in a throwaway
 * workspace and a temporary upload folder, both removed afterwards.
 * Skipped when no DATABASE_URL is available.
 */
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NOTIFY_EVENTS, type Channel, type NotifyEvent } from "@/lib/types";

/** WhatsApp for the given events, nothing for the rest. */
const whatsappFor = (...on: NotifyEvent[]) =>
  Object.fromEntries(NOTIFY_EVENTS.map((e) => [e, on.includes(e) ? ["whatsapp"] : []])) as Record<NotifyEvent, Channel[]>;

if (!process.env.DATABASE_URL && existsSync(".env")) process.loadEnvFile(".env");
// .env may hold real XpertApi and SMTP credentials: tests must never send real messages
for (const k of ["XPERTAPI_API_KEY", "XPERTAPI_USER_ID", "XPERTAPI_SESSION", "WHATSAPP_PROVIDER", "WHATSAPP_TOKEN", "SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"])
  delete process.env[k];
const hasDb = !!process.env.DATABASE_URL;
const suite = hasDb ? describe : describe.skip;

suite("task files on WhatsApp (database)", { timeout: 30_000 }, async () => {
  if (!hasDb) return;
  const { db } = await import("@/db");
  const s = await import("@/db/schema");
  const { and, eq, inArray } = await import("drizzle-orm");
  const { createTasks, addComment, changeStatus } = await import("@/server/tasks");
  const { runDeliveries } = await import("@/server/jobs/deliveries");
  const { actorForUser } = await import("@/server/actor-db");
  const { localClock } = await import("@/server/jobs/rules");

  const tag = randomBytes(4).toString("hex");
  const TZ = "Asia/Kolkata";
  let wsId = "";
  let uploads = "";
  const u = { admin: "", doer: "", watcher: "" };
  const sent: { action: string; number: string; caption: string | null; file: { name: string; type: string; size: number } | null }[] = [];

  const fakeXpertApi = vi.fn(async (url: string, init: RequestInit) => {
    const action = url.split("/").pop() ?? "";
    if (init.body instanceof FormData) {
      const f = init.body.get("file") as File;
      sent.push({ action, number: String(init.body.get("number")), caption: init.body.get("caption") as string | null, file: { name: f.name, type: f.type, size: f.size } });
    } else {
      const j = JSON.parse(String(init.body)) as { number: string; message: string };
      sent.push({ action, number: j.number, caption: null, file: null });
    }
    return new Response(JSON.stringify({ success: true }), { status: 200, headers: { "Content-Type": "application/json" } });
  });

  async function upload(name: string, bytes: number) {
    const key = `${wsId}/2026/12/${randomUUID()}-${name.replace(/[^a-zA-Z0-9.]/g, "")}`;
    await mkdir(join(uploads, wsId, "2026", "12"), { recursive: true });
    await writeFile(join(uploads, key), Buffer.alloc(bytes, 7));
    return key;
  }

  const actor = async (who: keyof typeof u) => {
    const a = await actorForUser(wsId, u[who]);
    if (!a) throw new Error(`${who} is not an active member`);
    return a;
  };
  const queued = () => db.select().from(s.deliveries).where(and(eq(s.deliveries.workspaceId, wsId), eq(s.deliveries.status, "queued")));
  const drain = () => runDeliveries(db, new Date(Date.now() + 120_000), { workspaceIds: [wsId], log: () => {} });

  beforeAll(async () => {
    uploads = await mkdtemp(join(tmpdir(), "tt-wa-files-"));
    const [ws] = await db
      .insert(s.workspaces)
      .values({
        name: `WhatsApp files test ${tag}`,
        timezone: TZ,
        settings: {
          notifyEmail: false,
          notifyPush: false,
          notifyWhatsapp: true,
          channelMatrix: whatsappFor("task_created", "task_comment", "task_completed"),
        },
      })
      .returning();
    wsId = ws.id;
    const names = Object.keys(u) as (keyof typeof u)[];
    const phones: Record<keyof typeof u, string> = { admin: "9000000001", doer: "9000000002", watcher: "9000000003" };
    const people = await db
      .insert(s.users)
      .values(names.map((n) => ({ email: `wa-files-${n}-${tag}@example.test`, firstName: n, lastName: "Test", phone: phones[n], countryCode: "+91" })))
      .returning();
    names.forEach((n, i) => (u[n] = people[i].id));
    await db.insert(s.memberships).values([
      { workspaceId: wsId, userId: u.admin, role: "admin" },
      { workspaceId: wsId, userId: u.doer, role: "member" },
      { workspaceId: wsId, userId: u.watcher, role: "member" },
    ]);
  });

  beforeEach(() => {
    vi.stubEnv("UPLOAD_DIR", uploads);
    vi.stubEnv("WHATSAPP_PROVIDER", "xpertapi");
    vi.stubEnv("XPERTAPI_USER_ID", "1234567890");
    vi.stubEnv("XPERTAPI_SESSION", "office");
    vi.stubEnv("XPERTAPI_API_KEY", "test-key");
    vi.stubGlobal("fetch", fakeXpertApi);
    sent.length = 0;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    // leave nothing queued for the next test
    await db.delete(s.deliveries).where(eq(s.deliveries.workspaceId, wsId));
  });

  afterAll(async () => {
    if (wsId) await db.delete(s.workspaces).where(eq(s.workspaces.id, wsId));
    const ids = Object.values(u).filter(Boolean);
    if (ids.length) await db.delete(s.users).where(inArray(s.users.id, ids));
    if (uploads) await rm(uploads, { recursive: true, force: true });
    await db.$client.end({ timeout: 5 });
  });

  async function newTask(attachments: { kind: "file" | "image" | "link"; name: string; storageKey?: string; mime?: string; url?: string }[]) {
    const [t] = await createTasks(await actor("admin"), {
      title: `Files ${tag}`,
      assigneeIds: [u.doer],
      watcherIds: [u.watcher],
      dueDate: localClock(new Date(), TZ).date,
      dueTime: "18:00",
      priority: "medium",
      attachments,
    });
    return t;
  }

  it("queues a new task's files after its text, for everyone but the person who created it", async () => {
    const pdf = await upload("Bill 7.pdf", 2048);
    const t = await newTask([
      { kind: "file", name: "Bill 7.pdf", storageKey: pdf, mime: "application/pdf" },
      { kind: "link", name: "Price list", url: "https://example.com/prices" },
    ]);
    const rows = await queued();
    const texts = rows.filter((r) => r.payload.kind !== "file");
    const files = rows.filter((r) => r.payload.kind === "file");
    expect(texts.map((r) => r.userId).sort()).toEqual([u.doer, u.watcher].sort());
    expect(files.map((r) => r.userId).sort()).toEqual([u.doer, u.watcher].sort()); // the link is not a file
    for (const f of files) {
      expect(f.payload).toMatchObject({ kind: "file", body: "Bill 7.pdf", taskId: t.id, seqNo: t.seqNo });
      expect(f.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 5_000); // after the text
    }
  });

  it("uploads the files through XpertApi with the task as the caption", async () => {
    const photo = await upload("site.jpg", 1000);
    const t = await newTask([{ kind: "image", name: "site.jpg", storageKey: photo, mime: "image/jpeg" }]);
    expect(await drain()).toMatchObject({ sent: 4 });
    expect(sent.filter((m) => m.action === "send-text").map((m) => m.number).sort()).toEqual(["919000000002", "919000000003"]);
    const files = sent.filter((m) => m.file);
    expect(files.map((m) => m.action)).toEqual(["send-image", "send-image"]);
    expect(files[0].file).toEqual({ name: "site.jpg", type: "image/jpeg", size: 1000 });
    expect(files[0].caption).toBe(`New task · T-${t.seqNo} Files ${tag}`);
    expect(sent.findIndex((m) => m.file)).toBeGreaterThan(sent.findIndex((m) => m.action === "send-text"));
  });

  it("sends a comment's files, and only those, to the others on the task", async () => {
    const first = await upload("first.pdf", 10);
    const t = await newTask([{ kind: "file", name: "first.pdf", storageKey: first, mime: "application/pdf" }]);
    await db.delete(s.deliveries).where(eq(s.deliveries.workspaceId, wsId));

    const sheet = await upload("stock.xlsx", 50);
    await addComment(await actor("doer"), t.id, {
      comment: "Counted",
      attachments: [{ kind: "file", name: "stock.xlsx", storageKey: sheet, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }],
    });
    const files = (await queued()).filter((r) => r.payload.kind === "file");
    expect(files.map((r) => r.userId).sort()).toEqual([u.admin, u.watcher].sort());
    expect(files.every((r) => r.payload.body === "stock.xlsx")).toBe(true);
    await drain();
    expect(sent.filter((m) => m.file).map((m) => m.action)).toEqual(["send-file", "send-file"]);
  });

  it("sends completion proof photos", async () => {
    const t = await newTask([]);
    await db.delete(s.deliveries).where(eq(s.deliveries.workspaceId, wsId));
    const proof = await upload("done.png", 300);
    await changeStatus(await actor("doer"), t.id, "completed", {
      comment: "Done",
      attachments: [{ kind: "image", name: "done.png", storageKey: proof, mime: "image/png" }],
    });
    const files = (await queued()).filter((r) => r.payload.kind === "file");
    expect(files.map((r) => r.userId).sort()).toEqual([u.admin, u.watcher].sort());
  });

  it("skips a file deleted before it went out, and fails one missing from storage", async () => {
    const a = await upload("gone.pdf", 10);
    const b = await upload("lost.pdf", 10);
    const t = await newTask([
      { kind: "file", name: "gone.pdf", storageKey: a, mime: "application/pdf" },
      { kind: "file", name: "lost.pdf", storageKey: b, mime: "application/pdf" },
    ]);
    await db.delete(s.taskAttachments).where(and(eq(s.taskAttachments.taskId, t.id), eq(s.taskAttachments.name, "gone.pdf")));
    await unlink(join(uploads, b));
    await drain();
    const rows = await db.select().from(s.deliveries).where(eq(s.deliveries.workspaceId, wsId));
    const gone = rows.filter((r) => r.payload.body === "gone.pdf");
    const lost = rows.filter((r) => r.payload.body === "lost.pdf");
    expect(gone.every((r) => r.status === "skipped" && r.error === "the file was removed")).toBe(true);
    expect(lost.every((r) => r.status === "failed" && r.error === "whatsapp file: missing from storage")).toBe(true);
    expect(sent.filter((m) => m.file)).toHaveLength(0);
  });

  it("queues no files when Meta sends WhatsApp, since its templates are text only", async () => {
    vi.stubEnv("WHATSAPP_PROVIDER", "meta");
    await db
      .update(s.workspaces)
      .set({
        settings: {
          notifyEmail: false,
          notifyPush: false,
          notifyWhatsapp: true,
          channelMatrix: whatsappFor("task_created"),
          whatsapp: { phoneNumberId: "105", templateName: "task_update", templateLang: "en" },
        },
      })
      .where(eq(s.workspaces.id, wsId));
    const key = await upload("meta.pdf", 10);
    await newTask([{ kind: "file", name: "meta.pdf", storageKey: key, mime: "application/pdf" }]);
    const rows = await queued();
    expect(rows.length).toBe(2); // the two texts
    expect(rows.some((r) => r.payload.kind === "file")).toBe(false);
  });
});

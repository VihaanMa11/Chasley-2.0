import { inArray } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { ActionError } from "@/server/actor";
import { getTaskDetail } from "@/server/tasks";
import { ApiError, json, withApi } from "../../_lib/http";
import { selectTasksById, taskByNumber, taskJson } from "../../_lib/tasks";

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** GET /api/v1/tasks/{number} — one task with its checklist, activity and people. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ number: string }> }) {
  return withApi(req, async ({ actor }) => {
    const t = await taskByNumber(actor, (await params).number);
    let d: Awaited<ReturnType<typeof getTaskDetail>>;
    try {
      d = await getTaskDetail(actor, t.id);
    } catch (e) {
      // don't reveal tasks the key's owner can't see
      if (e instanceof ActionError && e.code === "forbidden") throw new ApiError(404, "not_found", "Task not found.");
      throw e;
    }
    const [row] = await selectTasksById(actor, [t.id]);
    const people = d.watchers.length
      ? await db.select({ id: users.id, email: users.email }).from(users).where(inArray(users.id, d.watchers.map((w) => w.id)))
      : [];
    const emailOf = new Map(people.map((p) => [p.id, p.email]));
    const name = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`.trim();

    return json({
      ...taskJson(row),
      watchers: d.watchers.map((w) => ({ id: w.id, name: name(w), email: emailOf.get(w.id) ?? null })),
      tags: d.tags.map((x) => ({ id: x.id, name: x.name })),
      checklist: d.checklist.map((c) => ({ id: c.id, text: c.text, done: c.done, doneAt: iso(c.doneAt) })),
      reminders: d.reminders.map((r) => ({
        channel: r.channel,
        amount: r.amount,
        unit: r.unit,
        direction: r.direction,
        fireAt: iso(r.fireAt),
        sent: !!r.sentAt,
      })),
      links: d.attachments
        .filter((a) => a.kind === "link" && a.url)
        .map((a) => ({ name: a.name, url: a.url })),
      attachments: d.attachments
        .filter((a) => a.kind !== "link")
        .map((a) => ({ kind: a.kind, name: a.name, mime: a.mime, size: a.size, createdAt: iso(a.createdAt) })),
      activity: d.updates.map((u) => ({
        id: u.id,
        kind: u.kind,
        statusFrom: u.statusFrom,
        statusTo: u.statusTo,
        comment: u.comment,
        author: { id: u.authorId, name: u.authorName },
        createdAt: iso(u.createdAt),
      })),
      subtasks: d.subtasks.map((s) => ({ number: `T-${s.seqNo}`, title: s.title, status: s.status, dueAt: iso(s.dueAt) })),
      parent: d.parent ? { number: `T-${d.parent.seqNo}`, title: d.parent.title } : null,
      repeat: d.series ? { rule: d.series.rule, endDate: d.series.endDate, active: d.series.active } : null,
    });
  });
}

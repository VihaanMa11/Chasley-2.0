import { and, asc, eq, inArray, isNotNull, isNull, ne } from "drizzle-orm";
import { db } from "@/db";
import { deliveries, memberships, notifications, taskAttachments, taskWatchers, users, webhooks } from "@/db/schema";
import { NOTIFY_EVENT_LABEL, type Channel, type Frequency, type NotifyEvent, type WorkspaceSettings } from "@/lib/types";
import { whatsappProvider, whatsappReady } from "@/server/channels/whatsapp";

export type Q = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export type TaskLite = {
  id: string;
  workspaceId: string;
  seqNo: number;
  title: string;
  assignerId: string;
  assigneeId: string;
  frequency: Frequency;
  status: string;
  dueAt: Date;
  priority?: string;
};

export function channelEnabled(settings: WorkspaceSettings, ch: Channel): boolean {
  if (ch === "email") return settings.notifyEmail;
  if (ch === "push") return settings.notifyPush;
  return whatsappReady(settings);
}

export const taskUrl = (seqNo: number) => `${process.env.APP_URL ?? ""}/tasks/my?task=${seqNo}`;

/** Which uploaded files travel with an event on WhatsApp: the task's own, or those added by one update. */
export type EventFiles = { taskFiles: true } | { updateId: string };

/** At most this many files go out with one event, so a big upload doesn't flood people's chats. */
export const MAX_FILES_PER_EVENT = 10;
/** Files follow their text message after this long, so the text arrives first. */
const FILE_DELAY_MS = 15_000;

async function eventFiles(q: Q, taskId: string, which: EventFiles) {
  return q
    .select({ id: taskAttachments.id, name: taskAttachments.name })
    .from(taskAttachments)
    .where(
      and(
        eq(taskAttachments.taskId, taskId),
        "updateId" in which ? eq(taskAttachments.updateId, which.updateId) : isNull(taskAttachments.updateId),
        isNotNull(taskAttachments.storageKey),
        ne(taskAttachments.kind, "link"),
      ),
    )
    .orderBy(asc(taskAttachments.createdAt))
    .limit(MAX_FILES_PER_EVENT);
}

/**
 * Fan out a task event: an in-app notification for every person involved (except whoever did it),
 * external-channel deliveries per the channel matrix and the role × frequency matrix, and webhooks.
 */
export async function emitTaskEvent(
  q: Q,
  args: {
    settings: WorkspaceSettings;
    event: NotifyEvent;
    task: TaskLite;
    actorId: string | null;
    comment?: string | null;
    mentionIds?: string[];
    extraUserIds?: string[];
    /** uploaded files to send on WhatsApp after the text (XpertApi only) */
    files?: EventFiles;
  },
) {
  const { settings, event, task, actorId } = args;
  const watcherRows = await q
    .select({ userId: taskWatchers.userId })
    .from(taskWatchers)
    .where(eq(taskWatchers.taskId, task.id));
  const ids = new Set<string>([
    task.assigneeId,
    task.assignerId,
    ...watcherRows.map((w) => w.userId),
    ...(args.mentionIds ?? []),
    ...(args.extraUserIds ?? []),
  ]);
  if (actorId) ids.delete(actorId);

  let actorName = "System";
  if (actorId) {
    const [a] = await q.select({ f: users.firstName, l: users.lastName }).from(users).where(eq(users.id, actorId));
    if (a) actorName = `${a.f} ${a.l}`.trim();
  }
  const title = `${NOTIFY_EVENT_LABEL[event]} · T-${task.seqNo} ${task.title}`;
  const body = args.comment ? `${actorName}: ${args.comment}` : `by ${actorName}`;

  if (ids.size) {
    const recipients = await q
      .select({ userId: memberships.userId, role: memberships.role })
      .from(memberships)
      .where(
        and(
          eq(memberships.workspaceId, task.workspaceId),
          inArray(memberships.userId, [...ids]),
          isNull(memberships.deletedAt),
          eq(memberships.status, "active"),
        ),
      );
    if (recipients.length) {
      await q.insert(notifications).values(
        recipients.map((r) => ({
          workspaceId: task.workspaceId,
          userId: r.userId,
          event,
          taskId: task.id,
          actorId,
          title,
          body,
        })),
      );
      const channels = (settings.channelMatrix[event] ?? []).filter((c) => channelEnabled(settings, c));
      const rows = recipients.flatMap((r) => {
        const freqs = settings.frequencyMatrix[r.role]?.[event];
        if (freqs && !freqs.includes(task.frequency)) return [];
        return channels.map((channel) => ({
          workspaceId: task.workspaceId,
          userId: r.userId,
          channel,
          event,
          payload: { title, body, taskId: task.id, seqNo: task.seqNo, url: taskUrl(task.seqNo) },
        }));
      });
      if (rows.length) await q.insert(deliveries).values(rows);

      // each file is its own WhatsApp message, so a failed upload is retried without resending the text
      const waRows = rows.filter((r) => r.channel === "whatsapp");
      if (args.files && waRows.length && whatsappProvider() === "xpertapi") {
        const files = await eventFiles(q, task.id, args.files);
        const start = Date.now() + FILE_DELAY_MS;
        const fileRows = waRows.flatMap((r) =>
          files.map((f, i) => ({
            workspaceId: r.workspaceId,
            userId: r.userId,
            channel: "whatsapp",
            event,
            payload: { kind: "file", attachmentId: f.id, title, body: f.name, taskId: task.id, seqNo: task.seqNo, url: taskUrl(task.seqNo) },
            nextAttemptAt: new Date(start + i * 1000),
          })),
        );
        if (fileRows.length) await q.insert(deliveries).values(fileRows);
      }
    }
  }

  const hooks = await q
    .select()
    .from(webhooks)
    .where(and(eq(webhooks.workspaceId, task.workspaceId), eq(webhooks.active, true)));
  const targeted = hooks.filter((h) => h.events.length === 0 || h.events.includes(event));
  if (targeted.length) {
    await q.insert(deliveries).values(
      targeted.map((h) => ({
        workspaceId: task.workspaceId,
        userId: null,
        channel: "webhook",
        event,
        payload: {
          webhookId: h.id,
          body: {
            event,
            occurredAt: new Date().toISOString(),
            actor: actorId ? { id: actorId, name: actorName } : null,
            comment: args.comment ?? null,
            task: {
              id: task.id,
              number: `T-${task.seqNo}`,
              title: task.title,
              status: task.status,
              priority: task.priority ?? null,
              frequency: task.frequency,
              dueAt: task.dueAt.toISOString(),
              assigneeId: task.assigneeId,
              assignerId: task.assignerId,
            },
          },
        },
      })),
    );
  }
}

/** A plain in-app notification plus external deliveries, for reminders and digests. */
export async function notifyUser(
  q: Q,
  args: {
    settings: WorkspaceSettings;
    workspaceId: string;
    userId: string;
    event: string;
    title: string;
    body?: string | null;
    taskId?: string | null;
    channels: Channel[];
    url?: string;
  },
) {
  await q.insert(notifications).values({
    workspaceId: args.workspaceId,
    userId: args.userId,
    event: args.event,
    taskId: args.taskId ?? null,
    actorId: null,
    title: args.title,
    body: args.body ?? null,
  });
  const chans = args.channels.filter((c) => channelEnabled(args.settings, c));
  if (chans.length)
    await q.insert(deliveries).values(
      chans.map((channel) => ({
        workspaceId: args.workspaceId,
        userId: args.userId,
        channel,
        event: args.event,
        payload: { title: args.title, body: args.body ?? "", taskId: args.taskId ?? null, url: args.url ?? process.env.APP_URL ?? "" },
      })),
    );
}

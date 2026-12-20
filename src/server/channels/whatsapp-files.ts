import { readFile } from "node:fs/promises";
import { and, eq } from "drizzle-orm";
import { taskAttachments, tasks } from "@/db/schema";
import { resolveKey } from "@/server/storage";
import { errorCode, messageOf, type DeliveryRow, type SendContext, type SendResult } from "./types";
import { xpertApiSendFile, type XpertApiConfig } from "./xpertapi";

/** A queued WhatsApp delivery that carries one uploaded task file rather than text. */
export function isFileDelivery(d: Pick<DeliveryRow, "payload">): boolean {
  return d.payload?.kind === "file" && typeof d.payload.attachmentId === "string";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Send the file a delivery points at: looked up again at send time, so a file or task deleted in
 * the meantime is not sent. The caption is the notification's title (event, task number and title).
 */
export async function sendWhatsappFile(d: DeliveryRow, ctx: SendContext, cfg: XpertApiConfig, to: string): Promise<SendResult> {
  const id = String(d.payload?.attachmentId ?? "");
  if (!UUID.test(id)) return { status: "failed", error: "whatsapp file: bad attachment id" };
  const [a] = await ctx.q
    .select({
      name: taskAttachments.name,
      storageKey: taskAttachments.storageKey,
      mime: taskAttachments.mime,
      taskDeletedAt: tasks.deletedAt,
    })
    .from(taskAttachments)
    .innerJoin(tasks, eq(tasks.id, taskAttachments.taskId))
    .where(and(eq(taskAttachments.id, id), eq(tasks.workspaceId, d.workspaceId)));
  if (!a?.storageKey) return { status: "skipped", reason: "the file was removed" };
  if (a.taskDeletedAt) return { status: "skipped", reason: "the task was deleted" };

  const path = resolveKey(a.storageKey);
  if (!path) return { status: "failed", error: "whatsapp file: unusable storage key" };
  let data: Uint8Array;
  try {
    data = new Uint8Array(await readFile(path));
  } catch (e) {
    const code = errorCode(e);
    // a file that is gone from disk won't come back; anything else (a busy disk) may pass later
    return code === "ENOENT" ? { status: "failed", error: "whatsapp file: missing from storage" } : { status: "retry", error: `whatsapp file: ${code}` };
  }
  return xpertApiSendFile(cfg, to, { data, filename: a.name, mimeType: a.mime ?? "application/octet-stream" }, messageOf(d).title);
}

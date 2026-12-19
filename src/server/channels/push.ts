import { eq, inArray } from "drizzle-orm";
import { sendNotification, WebPushError } from "web-push";
import { pushSubscriptions } from "@/db/schema";
import { assertPublicUrl, BlockedTargetError } from "./net-guard";
import { errorCode, messageOf, type ChannelSender } from "./types";

export type VapidConfig = { publicKey: string; privateKey: string; subject: string };

export function vapidConfig(env: Record<string, string | undefined> = process.env): VapidConfig | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  const subject = env.VAPID_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

export const sendPush: ChannelSender = async (d, ctx) => {
  const vapid = vapidConfig();
  if (!vapid) return { status: "skipped", reason: "web push is not configured" };
  if (!d.userId) return { status: "skipped", reason: "no recipient" };
  const subs = await ctx.q.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, d.userId));
  if (!subs.length) return { status: "skipped", reason: "no browser subscriptions" };

  const m = messageOf(d);
  const payload = JSON.stringify({
    title: m.title.slice(0, 200),
    body: m.body.slice(0, 500),
    url: m.url,
    tag: m.taskId ?? undefined,
  });

  let sent = 0;
  let transient = "";
  const gone: string[] = [];
  for (const s of subs) {
    try {
      await assertPublicUrl(s.endpoint);
      await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
        vapidDetails: vapid,
        TTL: 24 * 3600,
        timeout: 10_000,
        urgency: "normal",
      });
      sent++;
    } catch (e) {
      if (e instanceof WebPushError && (e.statusCode === 404 || e.statusCode === 410)) gone.push(s.id);
      else if (e instanceof BlockedTargetError && e.message === "host does not resolve") transient = "push: host does not resolve";
      else if (e instanceof BlockedTargetError) gone.push(s.id); // not a public push service: drop it
      else if (e instanceof WebPushError && e.statusCode >= 400 && e.statusCode < 500 && e.statusCode !== 429) {
        // payload or key problem for this subscription; nothing to retry
      } else transient = e instanceof WebPushError ? `push: HTTP ${e.statusCode}` : `push: ${errorCode(e)}`;
    }
  }
  if (gone.length) await ctx.q.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, gone));
  if (sent) return { status: "sent" };
  if (transient) return { status: "retry", error: transient };
  if (gone.length === subs.length) return { status: "skipped", reason: "browser subscriptions expired" };
  return { status: "failed", error: "push: rejected by the push service" };
};

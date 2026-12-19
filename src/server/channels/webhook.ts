import { createHmac, timingSafeEqual } from "node:crypto";
import http from "node:http";
import https from "node:https";
import { and, eq } from "drizzle-orm";
import { webhooks } from "@/db/schema";
import { allowPrivateTargets, assertPublicUrl, BlockedTargetError, guardedLookup } from "./net-guard";
import { appName, errorCode, type ChannelSender } from "./types";

export const WEBHOOK_TIMEOUT_MS = 10_000;

/** `sha256=<hex HMAC-SHA256(secret, "<timestamp>.<body>")>` */
export function signWebhook(secret: string, timestamp: number, body: string): string {
  return `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

/** Receiver-side check (also used in tests and shown in docs/API.md). */
export function verifyWebhookSignature(
  secret: string,
  header: { timestamp: string | null; signature: string | null },
  body: string,
  opts: { toleranceSec?: number; nowSec?: number } = {},
): boolean {
  const ts = Number(header.timestamp);
  if (!header.signature || !Number.isInteger(ts)) return false;
  const now = opts.nowSec ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > (opts.toleranceSec ?? 300)) return false;
  const expected = Buffer.from(signWebhook(secret, ts, body));
  const given = Buffer.from(header.signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function webhookHeaders(args: {
  event: string;
  deliveryId: string;
  timestamp: number;
  secret: string;
  body: string;
}): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "User-Agent": `${appName().replace(/[^\w.-]+/g, "-")}-Webhooks`,
    "X-Webhook-Event": args.event,
    "X-Webhook-Id": args.deliveryId,
    "X-Webhook-Timestamp": String(args.timestamp),
    "X-Webhook-Signature": signWebhook(args.secret, args.timestamp, args.body),
  };
}

/** POST without following redirects; resolves with the status code once headers arrive. */
function post(url: URL, body: string, headers: Record<string, string>, allowPrivate: boolean): Promise<number> {
  const mod = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.request(
      url,
      {
        method: "POST",
        headers: { ...headers, "Content-Length": String(Buffer.byteLength(body)) },
        lookup: guardedLookup(allowPrivate) as unknown as http.RequestOptions["lookup"],
        timeout: WEBHOOK_TIMEOUT_MS,
        agent: false,
      },
      (res) => {
        clearTimeout(deadline);
        resolve(res.statusCode ?? 0);
        res.destroy();
      },
    );
    const deadline = setTimeout(() => req.destroy(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })), WEBHOOK_TIMEOUT_MS);
    req.on("timeout", () => req.destroy(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })));
    req.on("error", (e) => {
      clearTimeout(deadline);
      reject(e);
    });
    req.end(body);
  });
}

export const sendWebhook: ChannelSender = async (d, ctx) => {
  const webhookId = typeof d.payload.webhookId === "string" ? d.payload.webhookId : null;
  if (!webhookId) return { status: "failed", error: "payload has no webhookId" };
  const [hook] = await ctx.q
    .select()
    .from(webhooks)
    .where(and(eq(webhooks.id, webhookId), eq(webhooks.workspaceId, d.workspaceId)));
  if (!hook) return { status: "skipped", reason: "webhook deleted" };
  if (!hook.active) return { status: "skipped", reason: "webhook inactive" };

  const allowPrivate = allowPrivateTargets();
  let url: URL;
  try {
    url = await assertPublicUrl(hook.url, { allowPrivate });
  } catch (e) {
    if (e instanceof BlockedTargetError) {
      // DNS hiccups are worth retrying; a private or malformed target is not
      return e.message === "host does not resolve"
        ? { status: "retry", error: "webhook: host does not resolve" }
        : { status: "failed", error: `webhook refused: ${e.message}` };
    }
    throw e;
  }

  const body = JSON.stringify(d.payload.body ?? {});
  const timestamp = Math.floor(Date.now() / 1000);
  const headers = webhookHeaders({ event: d.event, deliveryId: d.id, timestamp, secret: hook.secret, body });
  try {
    const status = await post(url, body, headers, allowPrivate);
    if (status >= 200 && status < 300) return { status: "sent" };
    return { status: "retry", error: `webhook: HTTP ${status}` };
  } catch (e) {
    const code = errorCode(e);
    if (code === "EBLOCKED") return { status: "failed", error: "webhook refused: host resolves to a private or local address" };
    return { status: "retry", error: `webhook: ${code}` };
  }
};

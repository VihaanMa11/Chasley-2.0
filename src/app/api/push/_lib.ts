import { z } from "zod";
import { getCurrent, type Current } from "@/lib/current";

export const MAX_SUBSCRIPTIONS_PER_USER = 10;

export const subscriptionSchema = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(2000),
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]+={0,2}$/).min(20).max(200),
    auth: z.string().regex(/^[A-Za-z0-9_-]+={0,2}$/).min(8).max(100),
  }),
});

export const endpointSchema = z.object({ endpoint: z.url().max(2000) });

const fail = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * The signed-in user for a same-origin JSON POST, or an error response. Browsers always send
 * Origin on POST; refusing other origins keeps these cookie-authenticated endpoints out of
 * reach of other sites.
 */
export async function sessionFor(req: Request): Promise<{ cur: Current; body: unknown } | Response> {
  const origin = req.headers.get("origin");
  if (origin) {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    let ok = false;
    try {
      ok = new URL(origin).host === host;
    } catch {
      ok = false;
    }
    if (!ok) return fail(403, "forbidden", "Cross-site requests are not allowed.");
  }
  const cur = await getCurrent();
  if (!cur) return fail(401, "unauthorized", "Sign in again.");
  const text = await req.text();
  if (text.length > 8_000) return fail(413, "too_large", "The request body is too large.");
  try {
    return { cur, body: JSON.parse(text || "null") };
  } catch {
    return fail(400, "bad_request", "The request body must be valid JSON.");
  }
}

export const invalid = (message = "That subscription is not valid.") => fail(422, "invalid", message);

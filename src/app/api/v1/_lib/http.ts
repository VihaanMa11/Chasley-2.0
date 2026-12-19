import { and, eq, isNull } from "drizzle-orm";
import { ZodError } from "zod";
import { db } from "@/db";
import { apiKeys } from "@/db/schema";
import { ActionError, type Actor } from "@/server/actor";
import { actorForUser } from "@/server/actor-db";
import { API_RATE_LIMIT, API_RATE_WINDOW_MS, createRateLimiter, type RateLimitResult } from "./rate-limit";
import { sha256Hex } from "./schemas";

/** An error with an HTTP status, thrown inside handlers. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export function apiError(status: number, code: string, message: string, headers?: HeadersInit, details?: unknown): Response {
  return Response.json(
    { error: { code, message, ...(details === undefined ? {} : { details }) } },
    { status, headers: { "Cache-Control": "no-store", ...Object.fromEntries(new Headers(headers)) } },
  );
}

function rateHeaders(r: RateLimitResult): Record<string, string> {
  return {
    "X-RateLimit-Limit": String(r.limit),
    "X-RateLimit-Remaining": String(r.remaining),
    "X-RateLimit-Reset": String(Math.ceil(r.resetAt / 1000)),
  };
}

const g = globalThis as unknown as { __tasksApiLimiter?: ReturnType<typeof createRateLimiter> };
const limiter = (g.__tasksApiLimiter ??= createRateLimiter(API_RATE_LIMIT, API_RATE_WINDOW_MS));

export type ApiAuth = { actor: Actor; keyId: string; rate: RateLimitResult };

/** Resolve `Authorization: Bearer <key>` to the key creator's Actor, or an error response. */
export async function authenticate(req: Request): Promise<ApiAuth | Response> {
  const m = /^Bearer\s+(\S{8,256})\s*$/i.exec(req.headers.get("authorization") ?? "");
  if (!m)
    return apiError(401, "unauthorized", "Send your API key in the header 'Authorization: Bearer <key>'.", {
      "WWW-Authenticate": 'Bearer realm="api"',
    });
  const [key] = await db
    .select({ id: apiKeys.id, workspaceId: apiKeys.workspaceId, createdBy: apiKeys.createdBy, lastUsedAt: apiKeys.lastUsedAt })
    .from(apiKeys)
    .where(and(eq(apiKeys.keyHash, sha256Hex(m[1])), isNull(apiKeys.revokedAt)))
    .limit(1);
  if (!key)
    return apiError(401, "unauthorized", "This API key is not valid or has been revoked.", {
      "WWW-Authenticate": 'Bearer realm="api", error="invalid_token"',
    });

  const rate = limiter.hit(key.id);
  if (!rate.ok)
    return apiError(429, "rate_limited", `Too many requests: the limit is ${API_RATE_LIMIT} per minute per key.`, {
      ...rateHeaders(rate),
      "Retry-After": String(Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000))),
    });

  const now = new Date();
  if (!key.lastUsedAt || now.getTime() - key.lastUsedAt.getTime() >= 60_000)
    await db.update(apiKeys).set({ lastUsedAt: now }).where(eq(apiKeys.id, key.id));

  const actor = await actorForUser(key.workspaceId, key.createdBy);
  if (!actor)
    return apiError(403, "forbidden", "The person who created this API key is no longer an active member.", rateHeaders(rate));
  return { actor, keyId: key.id, rate };
}

function errorResponse(e: unknown): Response {
  if (e instanceof ApiError) return apiError(e.status, e.code, e.message, undefined, e.details);
  if (e instanceof ActionError) {
    if (e.code === "forbidden") return apiError(403, "forbidden", e.message);
    if (e.code === "not_found") return apiError(404, "not_found", e.message);
    return apiError(422, "invalid", e.message);
  }
  if (e instanceof ZodError)
    return apiError(
      422,
      "invalid",
      "Some fields are missing or invalid.",
      undefined,
      e.issues.map((i) => ({ field: i.path.join(".") || null, message: i.message })),
    );
  const code = e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : "";
  console.error(`api/v1: unexpected error ${code || (e instanceof Error ? e.name : "")}`.trim());
  return apiError(500, "server_error", "Something went wrong. Please try again.");
}

/** Authenticate, rate-limit, run the handler and turn thrown errors into JSON responses. */
export async function withApi(req: Request, fn: (auth: ApiAuth) => Promise<Response>): Promise<Response> {
  let auth: ApiAuth | Response;
  try {
    auth = await authenticate(req);
  } catch (e) {
    return errorResponse(e);
  }
  if (auth instanceof Response) return auth;
  let res: Response;
  try {
    res = await fn(auth);
  } catch (e) {
    res = errorResponse(e);
  }
  for (const [k, v] of Object.entries(rateHeaders(auth.rate))) res.headers.set(k, v);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

const MAX_BODY = 256 * 1024;

export async function readJson(req: Request): Promise<unknown> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BODY) throw new ApiError(413, "too_large", "The request body is too large.");
  const text = await req.text();
  if (text.length > MAX_BODY) throw new ApiError(413, "too_large", "The request body is too large.");
  try {
    return JSON.parse(text || "null");
  } catch {
    throw new ApiError(400, "bad_request", "The request body must be valid JSON.");
  }
}

export const json = (data: unknown, status = 200) => Response.json({ data }, { status });

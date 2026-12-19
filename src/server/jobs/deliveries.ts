import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { deliveries, users, workspaces } from "@/db/schema";
import { resolveSettings } from "@/lib/settings";
import type { WorkspaceSettings } from "@/lib/types";
import { SENDERS } from "@/server/channels";
import type { ChannelSender, DeliveryRow, Recipient, SendResult } from "@/server/channels/types";
import { defaultLog, safeError, type DB, type JobOptions } from "./common";
import { MAX_ATTEMPTS, nextRetryAt } from "./rules";

export type DeliveryCounts = { sent: number; skipped: number; retried: number; failed: number };

export const BATCH_SIZE = 50;
/** A claimed delivery is invisible to other claims for this long (covers a crash mid-send). */
const LEASE_MS = 10 * 60e3;
const CONCURRENCY = 8;
const MAX_BATCHES_PER_RUN = 20;

/** Claim up to `limit` due deliveries: lock them, count the attempt and push their next try past the lease. */
async function claim(db: DB, now: Date, limit: number, workspaceIds?: string[]): Promise<DeliveryRow[]> {
  return db.transaction(async (tx) => {
    const due = await tx
      .select({ id: deliveries.id })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.status, "queued"),
          lte(deliveries.nextAttemptAt, now),
          workspaceIds ? inArray(deliveries.workspaceId, workspaceIds) : undefined,
        ),
      )
      .orderBy(asc(deliveries.nextAttemptAt))
      .limit(limit)
      .for("update", { skipLocked: true });
    if (!due.length) return [];
    return tx
      .update(deliveries)
      .set({ attempts: sql`${deliveries.attempts} + 1`, nextAttemptAt: new Date(now.getTime() + LEASE_MS) })
      .where(inArray(deliveries.id, due.map((d) => d.id)))
      .returning();
  });
}

/** What to write back for a send result. */
export function outcome(d: Pick<DeliveryRow, "attempts">, r: SendResult, now: Date): Partial<DeliveryRow> {
  switch (r.status) {
    case "sent":
      return { status: "sent", sentAt: new Date(), error: null };
    case "skipped":
      return { status: "skipped", error: r.reason.slice(0, 300) };
    case "failed":
      return { status: "failed", error: r.error.slice(0, 300) };
    case "retry": {
      const next = nextRetryAt(d.attempts, now);
      return next
        ? { status: "queued", nextAttemptAt: next, error: r.error.slice(0, 300) }
        : { status: "failed", error: `${r.error.slice(0, 250)} (gave up after ${MAX_ATTEMPTS} attempts)` };
    }
  }
}

async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]);
    }),
  );
}

/**
 * Drain the outbox: claim queued deliveries in batches of 50 (FOR UPDATE SKIP LOCKED), send each
 * on its channel, then mark it sent / skipped / failed or schedule a retry with backoff.
 */
export async function runDeliveries(
  db: DB,
  now: Date,
  opts: JobOptions & { senders?: Record<string, ChannelSender>; batchSize?: number } = {},
): Promise<DeliveryCounts> {
  const log = opts.log ?? defaultLog;
  const senders = opts.senders ?? SENDERS;
  const counts: DeliveryCounts = { sent: 0, skipped: 0, retried: 0, failed: 0 };
  const settingsCache = new Map<string, { settings: WorkspaceSettings; name: string }>();
  const batchSize = opts.batchSize ?? BATCH_SIZE;

  for (let b = 0; b < MAX_BATCHES_PER_RUN; b++) {
    if (opts.shouldStop?.()) break;
    const batch = await claim(db, now, batchSize, opts.workspaceIds);
    if (!batch.length) break;

    const userIds = [...new Set(batch.map((d) => d.userId).filter((x): x is string => !!x))];
    const people = userIds.length
      ? await db
          .select({
            id: users.id,
            email: users.email,
            firstName: users.firstName,
            phone: users.phone,
            countryCode: users.countryCode,
          })
          .from(users)
          .where(inArray(users.id, userIds))
      : [];
    const byId = new Map<string, Recipient>(people.map((p) => [p.id, p]));
    const missing = [...new Set(batch.map((d) => d.workspaceId))].filter((id) => !settingsCache.has(id));
    if (missing.length) {
      const ws = await db
        .select({ id: workspaces.id, name: workspaces.name, settings: workspaces.settings })
        .from(workspaces)
        .where(inArray(workspaces.id, missing));
      for (const w of ws) settingsCache.set(w.id, { settings: resolveSettings(w.settings), name: w.name });
    }

    await pool(batch, CONCURRENCY, async (d) => {
      const sender = senders[d.channel];
      const ws = settingsCache.get(d.workspaceId);
      let result: SendResult;
      if (!sender) result = { status: "failed", error: `unknown channel ${d.channel.slice(0, 30)}` };
      else if (!ws) result = { status: "skipped", reason: "workspace not found" };
      else {
        try {
          result = await sender(d, {
            q: db,
            user: d.userId ? (byId.get(d.userId) ?? null) : null,
            settings: ws.settings,
            workspaceName: ws.name,
          });
        } catch (e) {
          result = { status: "retry", error: `${d.channel}: ${safeError(e)}` };
        }
      }
      const set = outcome(d, result, now);
      try {
        await db.update(deliveries).set(set).where(eq(deliveries.id, d.id));
      } catch (e) {
        log(`deliveries: could not record result for ${d.id}: ${safeError(e)}`);
        return;
      }
      if (set.status === "sent") counts.sent++;
      else if (set.status === "skipped") counts.skipped++;
      else if (set.status === "failed") counts.failed++;
      else counts.retried++;
      if (set.status === "failed") log(`deliveries: ${d.channel} ${d.id} failed: ${set.error}`);
    });
    if (batch.length < batchSize) break;
  }
  return counts;
}

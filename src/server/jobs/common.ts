import type { DB } from "@/db";

export type { DB };

export type JobOptions = {
  /** limit the job to these workspaces (tests); default all */
  workspaceIds?: string[];
  /** one-line log sink; default console.log with a timestamp */
  log?: (line: string) => void;
  /** checked between batches so a shutdown doesn't wait for a long backlog */
  shouldStop?: () => boolean;
};

export const defaultLog = (line: string) => console.log(`${new Date().toISOString()} ${line}`);

/**
 * A short, log-safe description of an unexpected error: Postgres code and constraint, or the
 * error class. Drizzle's own messages embed the query parameters (task titles, emails), so they
 * are never logged.
 */
export function safeError(e: unknown): string {
  const seen = new Set<unknown>();
  let cur: unknown = e;
  while (cur && typeof cur === "object" && !seen.has(cur)) {
    seen.add(cur);
    const o = cur as { code?: unknown; constraint_name?: unknown; table_name?: unknown; cause?: unknown };
    if (typeof o.code === "string" && /^[0-9A-Z]{5}$/.test(o.code)) {
      const where = [o.table_name, o.constraint_name].filter((x) => typeof x === "string").join(".");
      return `pg ${o.code}${where ? ` (${where})` : ""}`;
    }
    if (typeof o.code === "string") return o.code;
    cur = o.cause;
  }
  return e instanceof Error ? e.name : "error";
}

/** True for a Postgres unique violation, optionally on a specific constraint. */
export function isUniqueViolation(e: unknown, constraint?: string): boolean {
  const seen = new Set<unknown>();
  let cur: unknown = e;
  while (cur && typeof cur === "object" && !seen.has(cur)) {
    seen.add(cur);
    const o = cur as { code?: unknown; constraint_name?: unknown; cause?: unknown };
    if (o.code === "23505") return !constraint || o.constraint_name === constraint;
    cur = o.cause;
  }
  return false;
}

/** "created=3 duplicates=1" from non-zero counters; "" when nothing happened. */
export function summarize(counts: Record<string, number>): string {
  return Object.entries(counts)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${v}`)
    .join(" ");
}

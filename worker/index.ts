/**
 * Background worker: repeating tasks, reminders, the morning digest, the daily report and the
 * notification outbox. Runs under plain Node (`npm run worker`), never inside Next.js.
 *
 *   npm run worker              # loop: one tick every 30 s until SIGTERM / SIGINT
 *   npm run worker -- --once    # a single tick, then exit (cron or manual runs)
 *
 * Only one worker does work at a time: each tick first makes sure this process holds a
 * Postgres advisory lock on its own dedicated connection. A second worker stands by and takes
 * over if the first one dies (its connection closes, releasing the lock).
 */
import postgres from "postgres";
import { db } from "@/db";
import { closeChannels } from "@/server/channels";
import {
  defaultLog as log,
  runDailyReport,
  runDeliveries,
  runHousekeeping,
  runMorningDigest,
  runRecurrence,
  runReminders,
  safeError,
  summarize,
  type JobOptions,
} from "@/server/jobs";

const TICK_MS = Math.max(5_000, Number(process.env.WORKER_TICK_MS) || 30_000);
const SHUTDOWN_GRACE_MS = 25_000;
/** pg_try_advisory_lock(int, int) keys; any constants unique to this app will do */
const LOCK_KEYS = [0x7461, 0x736b] as const;
const once = process.argv.includes("--once");

let stopping = false;
let wake: (() => void) | null = null;
const shouldStop = () => stopping;

function onSignal(sig: string) {
  if (stopping) {
    log(`worker: ${sig} again, exiting now`);
    process.exit(1);
  }
  stopping = true;
  log(`worker: ${sig} received, finishing the current tick`);
  wake?.();
  setTimeout(() => {
    log("worker: shutdown took too long, exiting");
    process.exit(1);
  }, SHUTDOWN_GRACE_MS).unref();
}
process.on("SIGTERM", () => onSignal("SIGTERM"));
process.on("SIGINT", () => onSignal("SIGINT"));

const lockConn = postgres(process.env.DATABASE_URL!, {
  max: 1,
  idle_timeout: 0,
  max_lifetime: null,
  onnotice: () => {},
  connection: { application_name: "tasks-worker-lock" },
});

/** True when this process holds the worker lock (re-acquired after a reconnect if it is free). */
async function holdLock(): Promise<boolean> {
  const [k1, k2] = LOCK_KEYS;
  const [held] = await lockConn<{ ok: boolean }[]>`
    select exists (
      select 1 from pg_locks
       where locktype = 'advisory' and pid = pg_backend_pid() and granted
         and classid = ${k1}::int::oid and objid = ${k2}::int::oid and objsubid = 2
    ) as ok`;
  if (held.ok) return true;
  const [got] = await lockConn<{ ok: boolean }[]>`select pg_try_advisory_lock(${k1}::int, ${k2}::int) as ok`;
  return got.ok;
}

type Job = { name: string; run: (now: Date, opts: JobOptions) => Promise<Record<string, number>>; daily?: boolean };

const JOBS: Job[] = [
  { name: "recurrence", run: (now, o) => runRecurrence(db, now, o) },
  { name: "reminders", run: (now, o) => runReminders(db, now, o) },
  { name: "digest", run: (now, o) => runMorningDigest(db, now, o) },
  { name: "daily-report", run: (now, o) => runDailyReport(db, now, o) },
  // after the jobs above, so what they queued goes out in the same tick
  { name: "deliveries", run: (now, o) => runDeliveries(db, now, o) },
  { name: "housekeeping", run: (now) => runHousekeeping(db, now), daily: true },
];

let housekeptOn: string | null = null;

async function tick() {
  for (const job of JOBS) {
    if (stopping) break;
    const now = new Date();
    if (job.daily) {
      const today = now.toISOString().slice(0, 10);
      if (housekeptOn === today) continue;
      housekeptOn = today;
    }
    const started = Date.now();
    try {
      const counts = await job.run(now, { shouldStop, log });
      const line = summarize(counts);
      if (line) log(`${job.name}: ${line} (${Date.now() - started} ms)`);
    } catch (e) {
      log(`${job.name}: failed: ${safeError(e)}`);
    }
  }
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => {
    const t = setTimeout(done, ms);
    function done() {
      clearTimeout(t);
      wake = null;
      resolve();
    }
    wake = done;
  });
}

async function main() {
  log(`worker: started (pid ${process.pid}, ${once ? "single tick" : `tick every ${TICK_MS / 1000} s`})`);
  let holding: boolean | null = null;
  let dbDown = false;
  while (!stopping) {
    let ok = false;
    try {
      ok = await holdLock();
      if (dbDown) log("worker: database reachable again");
      dbDown = false;
    } catch (e) {
      if (!dbDown) log(`worker: cannot reach the database (${safeError(e)}); will keep trying`);
      dbDown = true;
    }
    if (!dbDown && ok !== holding) {
      log(ok ? "worker: lock acquired, running jobs" : "worker: another worker holds the lock; standing by");
      holding = ok;
    }
    if (ok) await tick();
    if (once) break;
    if (!stopping) await sleep(TICK_MS);
  }
  closeChannels();
  await lockConn.end({ timeout: 5 }); // closing the session releases the advisory lock
  await db.$client.end({ timeout: 5 });
  log("worker: stopped");
}

main().catch((e) => {
  log(`worker: crashed: ${safeError(e)}`);
  process.exit(1);
});

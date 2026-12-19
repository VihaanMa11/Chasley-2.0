import { sql } from "drizzle-orm";
import type { DB } from "./common";
import { KEEP_DELIVERIES_DAYS, KEEP_READ_NOTIFICATIONS_DAYS } from "./rules";

export type HousekeepingCounts = { deliveries: number; notifications: number };

/** Once a day: drop delivered/skipped outbox rows after 30 days and read notifications after 180. */
export async function runHousekeeping(db: DB, now: Date): Promise<HousekeepingCounts> {
  const d = await db.execute(sql`
    delete from deliveries
     where status in ('sent', 'skipped')
       and created_at < ${now.toISOString()}::timestamptz - make_interval(days => ${KEEP_DELIVERIES_DAYS})`);
  const n = await db.execute(sql`
    delete from notifications
     where read_at is not null
       and created_at < ${now.toISOString()}::timestamptz - make_interval(days => ${KEEP_READ_NOTIFICATIONS_DAYS})`);
  return { deliveries: d.count ?? 0, notifications: n.count ?? 0 };
}

import { and, desc, eq, notInArray } from "drizzle-orm";
import { db } from "@/db";
import { pushSubscriptions } from "@/db/schema";
import { MAX_SUBSCRIPTIONS_PER_USER, invalid, sessionFor, subscriptionSchema } from "../_lib";

/** POST /api/push/subscribe — save this browser's PushSubscription for the signed-in user. */
export async function POST(req: Request) {
  const s = await sessionFor(req);
  if (s instanceof Response) return s;
  const parsed = subscriptionSchema.safeParse(s.body);
  if (!parsed.success) return invalid();
  const { endpoint, keys } = parsed.data;
  await db
    .insert(pushSubscriptions)
    .values({ userId: s.cur.userId, endpoint, p256dh: keys.p256dh, auth: keys.auth })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { userId: s.cur.userId, p256dh: keys.p256dh, auth: keys.auth },
    });
  // keep the newest few per person
  const keep = await db
    .select({ id: pushSubscriptions.id })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, s.cur.userId))
    .orderBy(desc(pushSubscriptions.createdAt))
    .limit(MAX_SUBSCRIPTIONS_PER_USER);
  await db.delete(pushSubscriptions).where(
    and(
      eq(pushSubscriptions.userId, s.cur.userId),
      notInArray(
        pushSubscriptions.id,
        keep.map((k) => k.id),
      ),
    ),
  );
  return Response.json({ ok: true }, { status: 201, headers: { "Cache-Control": "no-store" } });
}

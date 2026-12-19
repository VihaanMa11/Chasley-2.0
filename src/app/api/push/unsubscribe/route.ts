import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { pushSubscriptions } from "@/db/schema";
import { endpointSchema, invalid, sessionFor } from "../_lib";

/** POST /api/push/unsubscribe — forget this browser's subscription. */
export async function POST(req: Request) {
  const s = await sessionFor(req);
  if (s instanceof Response) return s;
  const parsed = endpointSchema.safeParse(s.body);
  if (!parsed.success) return invalid();
  await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.endpoint, parsed.data.endpoint), eq(pushSubscriptions.userId, s.cur.userId)));
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

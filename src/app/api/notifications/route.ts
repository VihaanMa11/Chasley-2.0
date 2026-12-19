import { and, count, desc, eq, isNull } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db";
import { notifications, tasks } from "@/db/schema";
import { getCurrent } from "@/lib/current";

export async function GET(req: NextRequest) {
  const cur = await getCurrent();
  if (!cur) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const [{ n }] = await db
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, cur.userId), isNull(notifications.readAt)));
  if (!req.nextUrl.searchParams.get("items")) return NextResponse.json({ unread: n });
  const items = await db
    .select({
      id: notifications.id,
      title: notifications.title,
      body: notifications.body,
      createdAt: notifications.createdAt,
      readAt: notifications.readAt,
      seqNo: tasks.seqNo,
    })
    .from(notifications)
    .leftJoin(tasks, eq(tasks.id, notifications.taskId))
    .where(eq(notifications.userId, cur.userId))
    .orderBy(desc(notifications.createdAt))
    .limit(30);
  return NextResponse.json({ unread: n, items });
}

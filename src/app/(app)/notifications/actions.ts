"use server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { run } from "@/lib/action";
import { requireCurrent } from "@/lib/current";

const id = z.uuid();
const done = () => revalidatePath("/notifications");

export async function markNotificationReadAction(notificationId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(
        and(
          eq(notifications.id, id.parse(notificationId)),
          eq(notifications.userId, cur.userId),
          eq(notifications.workspaceId, cur.workspaceId),
          isNull(notifications.readAt),
        ),
      );
    done();
    return null;
  });
}

export async function markAllNotificationsReadAction() {
  return run(async () => {
    const cur = await requireCurrent();
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.userId, cur.userId), eq(notifications.workspaceId, cur.workspaceId), isNull(notifications.readAt)));
    done();
    return null;
  });
}

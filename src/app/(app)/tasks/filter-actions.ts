"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { savedFilters } from "@/db/schema";
import { run } from "@/lib/action";
import { requireCurrent } from "@/lib/current";

export async function saveFilterAction(page: string, name: string, query: string) {
  return run(async () => {
    const cur = await requireCurrent();
    const data = z
      .object({ page: z.string().regex(/^[a-z/]+$/).max(40), name: z.string().trim().min(1).max(60), query: z.string().max(2000) })
      .parse({ page, name, query });
    await db.insert(savedFilters).values({ workspaceId: cur.workspaceId, userId: cur.userId, ...data });
    revalidatePath(`/${data.page}`);
    return null;
  });
}

export async function deleteFilterAction(id: string) {
  return run(async () => {
    const cur = await requireCurrent();
    await db.delete(savedFilters).where(and(eq(savedFilters.id, z.uuid().parse(id)), eq(savedFilters.userId, cur.userId)));
    revalidatePath("/", "layout");
    return null;
  });
}

import type { Metadata } from "next";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { tags } from "@/db/schema";
import { ListManager } from "@/components/settings/list-manager";
import { requireCurrent } from "@/lib/current";
import { can } from "@/lib/permissions";

export const metadata: Metadata = { title: "Tags" };

export default async function TagsPage() {
  const cur = await requireCurrent();
  if (!can(cur, "customize.category")) notFound();
  const rows = await db
    .select({
      id: tags.id,
      name: tags.name,
      color: tags.color,
      uses: sql<number>`(select count(*)::int from task_tags tt join tasks t on t.id = tt.task_id where tt.tag_id = ${tags.id} and t.deleted_at is null)`,
    })
    .from(tags)
    .where(and(eq(tags.workspaceId, cur.workspaceId), isNull(tags.deletedAt)))
    .orderBy(asc(tags.name));
  return <ListManager kind="tag" items={rows.map((r) => ({ ...r, parentId: null }))} />;
}

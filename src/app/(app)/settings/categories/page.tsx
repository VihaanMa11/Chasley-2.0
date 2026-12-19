import type { Metadata } from "next";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { categories } from "@/db/schema";
import { ListManager } from "@/components/settings/list-manager";
import { requireCurrent } from "@/lib/current";
import { can } from "@/lib/permissions";

export const metadata: Metadata = { title: "Categories" };

export default async function CategoriesPage() {
  const cur = await requireCurrent();
  if (!can(cur, "customize.category")) notFound();
  const rows = await db
    .select({
      id: categories.id,
      name: categories.name,
      color: categories.color,
      parentId: categories.parentId,
      uses: sql<number>`(select count(*)::int from tasks t where t.category_id = ${categories.id} and t.deleted_at is null)`,
    })
    .from(categories)
    .where(and(eq(categories.workspaceId, cur.workspaceId), isNull(categories.deletedAt)))
    .orderBy(asc(categories.sortOrder), asc(categories.name));
  return <ListManager kind="category" items={rows} />;
}

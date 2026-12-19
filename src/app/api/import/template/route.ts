import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { categories } from "@/db/schema";
import { getCurrent } from "@/lib/current";
import { can } from "@/lib/permissions";
import { todayIn } from "@/lib/time";
import { importTemplateCsv } from "@/server/import-export";

/** A two-row example file for the task importer, using the signed-in user as the assignee. */
export async function GET() {
  const cur = await getCurrent();
  if (!cur) return new Response("Sign in again.", { status: 401 });
  if (!can(cur, "task.import")) return new Response("You don't have permission to import tasks.", { status: 403 });
  const [cat] = await db
    .select({ name: categories.name })
    .from(categories)
    .where(and(eq(categories.workspaceId, cur.workspaceId), isNull(categories.deletedAt)))
    .orderBy(asc(categories.sortOrder), asc(categories.name))
    .limit(1);
  const csv = importTemplateCsv(
    { email: cur.user.email, name: `${cur.user.firstName} ${cur.user.lastName}`.trim(), category: cat?.name },
    todayIn(cur.timezone),
  );
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="task-import-template.csv"',
      "Cache-Control": "no-store",
    },
  });
}

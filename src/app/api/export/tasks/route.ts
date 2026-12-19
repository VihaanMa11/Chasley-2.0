import { type NextRequest } from "next/server";
import { getCurrent } from "@/lib/current";
import { parseTaskQuery } from "@/lib/task-query";
import { todayIn } from "@/lib/time";
import { ActionError } from "@/server/actor";
import { EXPORT_VIEWS, exportTasksCsv, type ExportView } from "@/server/import-export";

/**
 * CSV of the tasks a list shows: /api/export/tasks?view=my|delegated|subscribed|all plus the
 * list's own query parameters (status, range, filters, sort). Limited by the task.export scope.
 */
export async function GET(req: NextRequest) {
  const cur = await getCurrent();
  if (!cur) return new Response("Sign in again to export.", { status: 401 });
  const sp = req.nextUrl.searchParams;
  const view = sp.get("view") ?? "my";
  if (!(EXPORT_VIEWS as readonly string[]).includes(view)) return new Response("Unknown task list.", { status: 400 });
  const query = parseTaskQuery(Object.fromEntries(sp.entries()));
  try {
    const csv = await exportTasksCsv(cur, view as ExportView, query);
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="tasks-${view}-${todayIn(cur.timezone)}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof ActionError) return new Response(e.message, { status: e.code === "forbidden" ? 403 : 400 });
    throw e;
  }
}

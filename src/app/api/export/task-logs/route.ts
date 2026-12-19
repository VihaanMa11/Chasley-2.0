import { type NextRequest } from "next/server";
import { getCurrent } from "@/lib/current";
import { todayIn } from "@/lib/time";
import { ActionError } from "@/server/actor";
import { exportTaskLogsCsv } from "@/server/import-export";

const isDate = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** CSV of task updates between ?from=YYYY-MM-DD and ?to=YYYY-MM-DD (inclusive, workspace time zone). */
export async function GET(req: NextRequest) {
  const cur = await getCurrent();
  if (!cur) return new Response("Sign in again to export.", { status: 401 });
  const sp = req.nextUrl.searchParams;
  const today = todayIn(cur.timezone);
  const from = sp.get("from");
  const to = sp.get("to");
  if ((from && !isDate(from)) || (to && !isDate(to))) return new Response("Use dates like 2027-01-31.", { status: 400 });
  const start = from ?? `${today.slice(0, 8)}01`;
  const end = to ?? today;
  try {
    const csv = await exportTaskLogsCsv(cur, start, end);
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="task-logs-${start}-to-${end}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof ActionError) return new Response(e.message, { status: e.code === "forbidden" ? 403 : 400 });
    throw e;
  }
}

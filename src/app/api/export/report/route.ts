import { type NextRequest } from "next/server";
import { parseDashboardQuery } from "@/components/dashboard/query";
import { getCurrent } from "@/lib/current";
import { todayIn } from "@/lib/time";
import { getReport, reportCsv } from "@/server/reports";

/**
 * CSV of one dashboard report tab, with the same filters and the same visibility rules as the
 * dashboard (getReport only counts tasks this user may see, in their workspace).
 */
export async function GET(req: NextRequest) {
  const cur = await getCurrent();
  if (!cur) return new Response("Sign in to download reports.", { status: 401 });

  const query = parseDashboardQuery(Object.fromEntries(req.nextUrl.searchParams));
  const rows = await getReport(cur, query, query.tab);
  const csv = reportCsv(query.tab, rows, cur.timezone);
  const name = `task-report-${query.tab}-${query.range === "custom" ? `${query.from ?? "start"}_${query.to ?? "end"}` : query.range.replace("_", "-")}-${todayIn(cur.timezone)}.csv`;

  return new Response(`﻿${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

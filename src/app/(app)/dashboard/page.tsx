import type { Metadata } from "next";
import { Dashboard } from "@/components/dashboard/dashboard";
import { parseDashboardQuery } from "@/components/dashboard/query";
import { requireCurrent } from "@/lib/current";
import { scopeOf } from "@/lib/permissions";
import { getReport, getReportSummary, rangeDates } from "@/server/reports";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const cur = await requireCurrent();
  const query = parseDashboardQuery(await searchParams);

  // Every query below is scoped to the workspace and to the tasks this user may see.
  const [summary, rows, byEmployee, byCategory] = await Promise.all([
    getReportSummary(cur, query),
    query.view === "table" ? getReport(cur, query, query.tab) : Promise.resolve(null),
    query.view === "charts" ? getReport(cur, query, "employees") : Promise.resolve(null),
    query.view === "charts" ? getReport(cur, query, "categories") : Promise.resolve(null),
  ]);

  return (
    <Dashboard
      query={query}
      summary={summary}
      rows={rows}
      charts={byEmployee && byCategory ? { byEmployee, byCategory } : null}
      bounds={rangeDates(cur.timezone, query)}
      canViewAll={scopeOf(cur, "task.view_all") !== "none"}
    />
  );
}

"use client";

import { ChartPie, Download, Table2 } from "lucide-react";
import { DateTime } from "luxon";
import { NativeSelect } from "@/components/native-select";
import { useQueryParams } from "@/components/tasks/use-query-params";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/components/workspace-context";
import { RANGE_LABEL } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { ReportRow, ReportSummary } from "@/server/reports";
import { DashboardFilters } from "./dashboard-filters";
import { KpiCards } from "./kpi-cards";
import { exportSearch, fmtNum, REPORT_TABS, TAB_LABEL, type DashboardQuery, type LinkCtx } from "./query";
import { ReportCharts } from "./report-charts";
import { ReportTable } from "./report-table";
import { ScoreLegend, ScoreRing } from "./score-ring";

function periodText(q: DashboardQuery, bounds: { from: string | null; to: string | null }) {
  if (q.range === "all" || (!bounds.from && !bounds.to)) return "All due dates";
  const f = bounds.from ? DateTime.fromISO(bounds.from) : null;
  const t = bounds.to ? DateTime.fromISO(bounds.to) : null;
  const label = q.range === "custom" ? "Due" : `${RANGE_LABEL[q.range]}:`;
  if (f && t) {
    if (f.hasSame(t, "day")) return `${label} ${f.toFormat("d LLL yyyy")}`;
    const left = f.hasSame(t, "year") ? (f.hasSame(t, "month") ? f.toFormat("d") : f.toFormat("d LLL")) : f.toFormat("d LLL yyyy");
    return `${label} ${left} – ${t.toFormat("d LLL yyyy")}`;
  }
  return f ? `${label} from ${f.toFormat("d LLL yyyy")}` : `${label} until ${t!.toFormat("d LLL yyyy")}`;
}

export function Dashboard({
  query,
  summary,
  rows,
  charts,
  bounds,
  canViewAll,
}: {
  query: DashboardQuery;
  summary: ReportSummary;
  rows: ReportRow[] | null;
  charts: { byEmployee: ReportRow[]; byCategory: ReportRow[] } | null;
  bounds: { from: string | null; to: string | null };
  canViewAll: boolean;
}) {
  const { me } = useWorkspace();
  const { set } = useQueryParams();
  const ctx: LinkCtx = { q: query, meId: me.id, canViewAll, bounds };

  const viewToggle = (
    <div className="flex rounded-md border p-0.5" role="group" aria-label="View">
      {(
        [
          ["table", Table2, "Table"],
          ["charts", ChartPie, "Charts"],
        ] as const
      ).map(([k, Icon, label]) => (
        <button
          key={k}
          type="button"
          aria-pressed={query.view === k}
          onClick={() => set({ view: k === "table" ? null : k })}
          className={cn(
            "flex items-center gap-1.5 rounded px-2.5 py-1 text-xs",
            query.view === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <Icon className="size-3.5" />
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted-foreground">How the tasks you can see are going, by due date</p>
        </div>
        <div className="flex items-center gap-3 rounded-xl bg-card py-2 pr-4 pl-2 ring-1 ring-foreground/10">
          <ScoreRing score={summary.score} size={44} />
          <div className="leading-tight">
            <div className="text-sm font-medium">
              {fmtNum(summary.total)} task{summary.total === 1 ? "" : "s"}
            </div>
            <div className="text-xs text-muted-foreground">{periodText(query, bounds)}</div>
          </div>
        </div>
      </div>

      <DashboardFilters query={query} bounds={bounds} end={viewToggle} />

      <KpiCards summary={summary} ctx={ctx} />

      {query.view === "charts" && charts ? (
        <ReportCharts summary={summary} byEmployee={charts.byEmployee} byCategory={charts.byCategory} ctx={ctx} />
      ) : (
        <section aria-label="Reports" className="space-y-3">
          <div className="flex items-end gap-2 sm:border-b">
            <NativeSelect
              aria-label="Report"
              className="min-w-0 flex-1 sm:hidden"
              value={query.tab}
              onChange={(e) => set({ tab: e.target.value === "employees" ? null : e.target.value })}
            >
              {REPORT_TABS.map((t) => (
                <option key={t} value={t}>
                  {TAB_LABEL[t]} report
                </option>
              ))}
            </NativeSelect>
            <div role="tablist" aria-label="Report" className="-mb-px hidden min-w-0 flex-1 gap-1 overflow-x-auto sm:flex">
              {REPORT_TABS.map((t) => {
                const active = query.tab === t;
                return (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => set({ tab: t === "employees" ? null : t })}
                    className={cn(
                      "border-b-2 px-3 py-2 text-sm whitespace-nowrap transition-colors",
                      active ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {TAB_LABEL[t]}
                  </button>
                );
              })}
            </div>
            <Button variant="outline" size="sm" className="shrink-0 max-sm:h-9 max-sm:px-3 sm:mb-1.5" asChild>
              <a href={`/api/export/report?${exportSearch(query)}`} download title="Download this report as CSV">
                <Download /> Download
              </a>
            </Button>
          </div>
          <ScoreLegend />
          {rows && <ReportTable key={query.tab} tab={query.tab} rows={rows} ctx={ctx} />}
        </section>
      )}
    </div>
  );
}

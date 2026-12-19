"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { DateTime } from "luxon";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/components/workspace-context";
import type { CalMode } from "@/lib/task-query";
import type { TaskRow } from "@/server/tasks";
import { cn } from "@/lib/utils";
import { displayStatus, STATUS_DOT, StatusBadge } from "./status";
import { useTaskDialog } from "./task-dialog-context";
import { useQueryParams } from "./use-query-params";

export function TaskCalendar({ rows, mode, date }: { rows: TaskRow[]; mode: CalMode; date?: string }) {
  const { workspace } = useWorkspace();
  const tz = workspace.timezone;
  const { set } = useQueryParams();
  const { openTask } = useTaskDialog();
  const today = DateTime.now().setZone(tz).startOf("day");
  const anchor = date ? DateTime.fromISO(date, { zone: tz }) : today;

  const byDay = new Map<string, TaskRow[]>();
  for (const r of rows) {
    const k = DateTime.fromJSDate(new Date(r.dueAt)).setZone(tz).toISODate()!;
    byDay.set(k, [...(byDay.get(k) ?? []), r]);
  }

  const step = (n: number) => {
    const unit = mode === "month" ? { months: n } : mode === "week" ? { weeks: n } : { days: n };
    set({ date: anchor.plus(unit).toISODate() });
  };

  let days: DateTime[] = [];
  if (mode === "month") {
    const start = anchor.startOf("month").startOf("week");
    days = Array.from({ length: 42 }, (_, i) => start.plus({ days: i }));
  } else if (mode === "week") {
    const start = anchor.startOf("week");
    days = Array.from({ length: 7 }, (_, i) => start.plus({ days: i }));
  } else days = [anchor];

  const title =
    mode === "month"
      ? anchor.toFormat("LLLL yyyy")
      : mode === "week"
        ? `${days[0].toFormat("d LLL")} – ${days[6].toFormat("d LLL yyyy")}`
        : anchor.toFormat("cccc, d LLLL yyyy");

  return (
    <div className="rounded-lg border bg-card">
      <div className="flex flex-wrap items-center gap-2 border-b p-2">
        <Button variant="outline" size="icon-sm" aria-label="Previous" onClick={() => step(-1)}>
          <ChevronLeft />
        </Button>
        <Button variant="outline" size="icon-sm" aria-label="Next" onClick={() => step(1)}>
          <ChevronRight />
        </Button>
        <Button variant="outline" size="sm" onClick={() => set({ date: null })}>
          Today
        </Button>
        <h2 className="ml-1 text-sm font-semibold">{title}</h2>
        <div className="ml-auto flex rounded-md border p-0.5">
          {(["month", "week", "day"] as const).map((m) => (
            <button
              key={m}
              onClick={() => set({ cal: m === "month" ? null : m })}
              className={cn("rounded px-2.5 py-1 text-xs capitalize", mode === m ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {mode === "day" ? (
        <ul className="divide-y">
          {(byDay.get(anchor.toISODate()!) ?? []).map((r) => (
            <li key={r.id}>
              <button onClick={() => openTask(r.seqNo)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-muted">
                <span className="w-16 text-xs text-muted-foreground">{DateTime.fromJSDate(new Date(r.dueAt)).setZone(tz).toFormat("h:mm a")}</span>
                <span className="font-mono text-xs text-muted-foreground">T-{r.seqNo}</span>
                <span className="flex-1 truncate">{r.title}</span>
                <span className="hidden text-xs text-muted-foreground sm:inline">{r.assigneeName}</span>
                <StatusBadge status={displayStatus(r)} />
              </button>
            </li>
          ))}
          {!(byDay.get(anchor.toISODate()!) ?? []).length && <li className="p-8 text-center text-sm text-muted-foreground">Nothing due this day.</li>}
        </ul>
      ) : (
        <div className="grid grid-cols-7">
          {days.slice(0, 7).map((d) => (
            <div key={d.weekday} className="border-b px-2 py-1.5 text-center text-xs font-medium text-muted-foreground">
              {d.toFormat("ccc")}
            </div>
          ))}
          {days.map((d) => {
            const k = d.toISODate()!;
            const items = byDay.get(k) ?? [];
            const outside = mode === "month" && d.month !== anchor.month;
            const max = mode === "month" ? 3 : 12;
            return (
              <div key={k} className={cn("min-h-28 border-r border-b p-1.5 last:border-r-0 [&:nth-child(7n)]:border-r-0", outside && "bg-muted/40", mode === "week" && "min-h-80")}>
                <button
                  onClick={() => set({ cal: "day", date: k })}
                  className={cn(
                    "mb-1 grid size-6 place-items-center rounded-full text-xs",
                    d.equals(today) ? "bg-primary font-semibold text-primary-foreground" : outside ? "text-muted-foreground" : "hover:bg-muted",
                  )}
                  aria-label={`Show ${d.toFormat("d LLLL")}`}
                >
                  {d.day}
                </button>
                <ul className="space-y-0.5">
                  {items.slice(0, max).map((r) => (
                    <li key={r.id}>
                      <button onClick={() => openTask(r.seqNo)} className="flex w-full items-center gap-1 truncate rounded px-1 py-0.5 text-left text-[0.7rem] hover:bg-muted">
                        <span className={cn("size-1.5 shrink-0 rounded-full", STATUS_DOT[displayStatus(r)])} />
                        <span className="truncate">{r.title}</span>
                      </button>
                    </li>
                  ))}
                  {items.length > max && (
                    <li>
                      <button onClick={() => set({ cal: "day", date: k })} className="px-1 text-[0.7rem] font-medium text-primary hover:underline">
                        +{items.length - max} more
                      </button>
                    </li>
                  )}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

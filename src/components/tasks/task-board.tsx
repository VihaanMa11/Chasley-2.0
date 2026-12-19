"use client";

import { ArrowDownUp, CalendarDays, Download, KanbanSquare, List, Loader2, Search, Trash2, CheckCircle2, RotateCcw, Inbox } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { changeStatusAction, deleteTasksAction, restoreTasksAction } from "@/app/(app)/tasks/actions";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useWorkspace } from "@/components/workspace-context";
import { GROUP_BYS, LIST_MAX, LIST_PAGE, type Tab, type TaskQuery } from "@/lib/task-query";
import { RANGE_LABEL, RANGE_PRESETS } from "@/lib/time";
import type { TaskRow, TaskView } from "@/server/tasks";
import { cn } from "@/lib/utils";
import { STATUS_DOT } from "./status";
import { useTaskDialog } from "./task-dialog-context";
import { FiltersPopover, SavedFilters } from "./task-filters";
import { TaskCalendar } from "./task-calendar";
import { TaskKanban } from "./task-kanban";
import { TaskList } from "./task-list";
import { useQueryParams } from "./use-query-params";

type Counts = { overdue: number; pending: number; in_progress: number; completed: number; total: number };

const TAB_LABEL: Record<Tab, string> = { all: "All", overdue: "Overdue", pending: "Pending", in_progress: "In Progress", completed: "Completed" };
const GROUP_LABEL: Record<(typeof GROUP_BYS)[number], string> = {
  status: "Status",
  frequency: "Frequency",
  priority: "Priority",
  category: "Category",
  assigner: "Assigned by",
  assignee: "Assigned to",
};

export function TaskBoard({
  view,
  title,
  blurb,
  rows,
  counts,
  query,
  savedFilters,
  canExport,
  canBulkDelete,
}: {
  view: TaskView;
  title: string;
  blurb: string;
  rows: TaskRow[];
  counts: Counts;
  query: TaskQuery;
  savedFilters: { id: string; name: string; query: string }[];
  canExport: boolean;
  canBulkDelete: boolean;
  today: string;
}) {
  const { set, pending: navigating, params } = useQueryParams();
  const { settings, perms } = useWorkspace();
  const shownTotal = view === "deleted" || query.status === "all" ? counts.total : counts[query.status];
  const { openTask, openCreate } = useTaskDialog();
  const [q, setQ] = useState(query.q);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, start] = useTransition();

  // keep the search box and selection in step with new server data (adjusting state during render)
  const [prevQ, setPrevQ] = useState(query.q);
  if (query.q !== prevQ) {
    setPrevQ(query.q);
    setQ(query.q);
  }
  const [prevRows, setPrevRows] = useState(rows);
  if (rows !== prevRows) {
    setPrevRows(rows);
    setSelected(new Set());
  }
  useEffect(() => {
    if (q === query.q) return;
    const t = setTimeout(() => set({ q }), 350);
    return () => clearTimeout(t);
  }, [q, query.q, set]);

  const needsExtras = settings.remarksRequired || settings.attachmentRequired || settings.imageRequired;
  const quickStatus = (row: TaskRow, to: "pending" | "in_progress" | "completed") => {
    if (to === "completed" && needsExtras) return openTask(row.seqNo);
    start(async () => {
      const res = await changeStatusAction(row.id, to);
      if (!res.ok) return void toast.error(res.error);
      toast.success(`T-${row.seqNo} ${to === "completed" ? "completed" : to === "in_progress" ? "started" : "moved to pending"}`);
    });
  };
  const bulk = (fn: () => Promise<{ ok: boolean; error?: string }>, msg: string) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) return void toast.error(res.error ?? "Failed");
      toast.success(msg);
      setSelected(new Set());
    });

  const tabs: Tab[] = ["all", "overdue", "pending", "in_progress", "completed"];
  const exportHref = `/api/export/tasks?view=${view}&${new URLSearchParams(
    [...params.entries()].filter(([k]) => k !== "task" && k !== "layout"),
  ).toString()}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          <p className="text-sm text-muted-foreground">{blurb}</p>
        </div>
        <div className="flex items-center gap-2">
          {canExport && (
            <Button variant="outline" size="sm" asChild>
              <a href={exportHref}>
                <Download /> Export
              </a>
            </Button>
          )}
          {view !== "deleted" && perms["task.create"] === true && (
            <Button size="sm" onClick={() => openCreate()}>
              New task
            </Button>
          )}
        </div>
      </div>

      {view !== "deleted" && !(query.layout === "kanban" && query.groupBy === "status") && query.layout !== "calendar" && (
        <div role="tablist" aria-label="Status" className="flex gap-1 overflow-x-auto border-b">
          {tabs.map((t) => {
            const n = t === "all" ? counts.total : counts[t];
            const active = query.status === t;
            return (
              <button
                key={t}
                role="tab"
                aria-selected={active}
                onClick={() => set({ status: t === "all" ? null : t })}
                className={cn(
                  "-mb-px flex items-center gap-2 border-b-2 px-3 py-2 text-sm whitespace-nowrap transition-colors",
                  active ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {t !== "all" && <span className={cn("size-2 rounded-full", STATUS_DOT[t])} />}
                {TAB_LABEL[t]}
                <span className={cn("rounded-full px-1.5 text-xs", active ? "bg-primary text-primary-foreground" : "bg-muted")}>{n}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title or T-number" className="h-8 pl-8" aria-label="Search tasks" />
        </div>
        {query.layout !== "calendar" && (
          <NativeSelect aria-label="Date range" className="w-36" value={query.range} onChange={(e) => set({ range: e.target.value === "all" ? null : e.target.value })}>
            {RANGE_PRESETS.filter((r) => r !== "custom").map((r) => (
              <option key={r} value={r}>
                {r === "all" ? (view === "deleted" ? "Any time" : "Any due date") : RANGE_LABEL[r]}
              </option>
            ))}
          </NativeSelect>
        )}
        <FiltersPopover query={query} hide={view === "my" ? ["assignee"] : view === "delegated" ? ["assigner"] : []} />
        <SavedFilters page={`tasks/${view}`} saved={savedFilters} />
        {query.layout === "list" && (
          <Button variant="outline" size="sm" onClick={() => set({ sort: query.sort === "asc" ? "desc" : null })} title="Sort by due date">
            <ArrowDownUp /> Due {query.sort === "asc" ? "↑" : "↓"}
          </Button>
        )}
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <Switch checked={query.parentOnly} onCheckedChange={(c) => set({ parent: c ? "1" : null })} aria-label="Parent tasks only" />
          Parent tasks only
        </label>
        {navigating && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        <div className="ml-auto flex items-center gap-2">
          {query.layout === "kanban" && (
            <NativeSelect aria-label="Group by" className="w-40" value={query.groupBy} onChange={(e) => set({ group: e.target.value === "status" ? null : e.target.value })}>
              {GROUP_BYS.map((g) => (
                <option key={g} value={g}>
                  Group: {GROUP_LABEL[g]}
                </option>
              ))}
            </NativeSelect>
          )}
          {view !== "deleted" && (
            <div className="flex rounded-md border p-0.5" role="group" aria-label="Layout">
              {(
                [
                  ["list", List, "List"],
                  ["kanban", KanbanSquare, "Kanban"],
                  ["calendar", CalendarDays, "Calendar"],
                ] as const
              ).map(([k, Icon, label]) => (
                <button
                  key={k}
                  aria-pressed={query.layout === k}
                  title={label}
                  onClick={() => set({ layout: k === "list" ? null : k })}
                  className={cn("flex items-center gap-1.5 rounded px-2 py-1 text-xs", query.layout === k ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
                >
                  <Icon className="size-3.5" />
                  <span className="hidden sm:inline">{label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-accent/40 px-3 py-2 text-sm">
          <span className="font-medium">{selected.size} selected</span>
          {view === "deleted" ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => bulk(() => restoreTasksAction([...selected]), "Restored")}>
              <RotateCcw /> Restore
            </Button>
          ) : (
            <>
              {!needsExtras && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    bulk(async () => {
                      for (const id of selected) {
                        const r = await changeStatusAction(id, "completed");
                        if (!r.ok) return r;
                      }
                      return { ok: true };
                    }, "Completed")
                  }
                >
                  <CheckCircle2 /> Complete
                </Button>
              )}
              {(canBulkDelete || selected.size === 1) && (
                <Button size="sm" variant="destructive" disabled={busy} onClick={() => bulk(() => deleteTasksAction([...selected]), "Deleted")}>
                  <Trash2 /> Delete
                </Button>
              )}
            </>
          )}
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        </div>
      )}

      {rows.length === 0 && query.layout !== "calendar" ? (
        <div className="grid place-items-center rounded-lg border border-dashed py-16 text-center">
          <Inbox className="size-8 text-muted-foreground" />
          <p className="mt-3 text-sm font-medium">No tasks here</p>
          <p className="text-sm text-muted-foreground">Try another tab, date range or filter.</p>
        </div>
      ) : query.layout === "kanban" ? (
        <TaskKanban rows={rows} groupBy={query.groupBy} onMoveStatus={quickStatus} />
      ) : query.layout === "calendar" ? (
        <TaskCalendar rows={rows} mode={query.cal} date={query.date} />
      ) : (
        <TaskList
          rows={rows}
          view={view}
          busy={busy}
          selected={selected}
          onSelect={(id, on) =>
            setSelected((s) => {
              const n = new Set(s);
              if (on) n.add(id);
              else n.delete(id);
              return n;
            })
          }
          onQuickStatus={quickStatus}
        />
      )}
      {rows.length >= query.limit && query.layout !== "calendar" && (
        <div className="flex flex-col items-center gap-2 py-2 text-xs text-muted-foreground">
          <p>
            Showing the first {rows.length.toLocaleString()} of {shownTotal.toLocaleString()} tasks.
          </p>
          {query.limit < LIST_MAX ? (
            <Button variant="outline" size="sm" disabled={navigating} onClick={() => set({ limit: String(query.limit + LIST_PAGE) })}>
              Show {Math.min(LIST_PAGE, shownTotal - rows.length).toLocaleString()} more
            </Button>
          ) : (
            <p>Narrow the date range or filters to see the rest.</p>
          )}
        </div>
      )}
    </div>
  );
}

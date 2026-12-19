"use client";

import { CheckCircle2, ChevronRight, ListChecks, Play, Repeat, RotateCcw, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { UserAvatar } from "@/components/user-avatar";
import { useWorkspace } from "@/components/workspace-context";
import { fmtDateTime, relative } from "@/lib/time";
import { FREQUENCY_LABEL } from "@/lib/types";
import type { TaskRow } from "@/server/tasks";
import { cn } from "@/lib/utils";
import { CategoryDot, displayStatus, PriorityLabel, StatusBadge } from "./status";
import { useTaskDialog } from "./task-dialog-context";

export function TaskList({
  rows,
  selected,
  onSelect,
  onQuickStatus,
  view,
  busy,
}: {
  rows: TaskRow[];
  selected: Set<string>;
  onSelect: (id: string, on: boolean) => void;
  onQuickStatus: (row: TaskRow, to: "in_progress" | "completed") => void;
  view: string;
  busy: boolean;
}) {
  const { workspace, me } = useWorkspace();
  const { openTask } = useTaskDialog();
  const showAssigner = view === "my";
  return (
    <ul className="divide-y overflow-hidden rounded-lg border bg-card">
      {rows.map((r) => {
        const ds = displayStatus(r);
        const person = showAssigner ? { name: r.assignerName, avatar: null, label: "by" } : { name: r.assigneeName, avatar: r.assigneeAvatar, label: "to" };
        const mine = r.assigneeId === me.id || r.assignerId === me.id;
        return (
          <li
            key={r.id}
            className={cn("group flex items-center gap-3 px-3 py-2.5 hover:bg-muted/50", selected.has(r.id) && "bg-accent/40")}
          >
            <Checkbox aria-label={`Select T-${r.seqNo}`} checked={selected.has(r.id)} onCheckedChange={(c) => onSelect(r.id, c === true)} />
            <button onClick={() => openTask(r.seqNo)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
              <span className={cn("h-9 w-1 shrink-0 rounded-full", { overdue: "bg-st-overdue", pending: "bg-st-pending", in_progress: "bg-st-progress", completed: "bg-st-done" }[ds])} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="shrink-0 font-mono text-[0.7rem] whitespace-nowrap text-muted-foreground">T-{r.seqNo}</span>
                  <span className={cn("truncate text-sm font-medium", ds === "completed" && "text-muted-foreground line-through decoration-1")}>{r.title}</span>
                </span>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                  <CategoryDot name={r.categoryName} color={r.categoryColor} />
                  <PriorityLabel priority={r.priority} />
                  {r.frequency !== "once" && (
                    <span className="inline-flex items-center gap-1">
                      <Repeat className="size-3" />
                      {FREQUENCY_LABEL[r.frequency]}
                    </span>
                  )}
                  {r.checklistTotal > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <ListChecks className="size-3" />
                      {r.checklistDone}/{r.checklistTotal}
                    </span>
                  )}
                  {r.subtaskCount > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <ChevronRight className="size-3" />
                      {r.subtaskCount} sub
                    </span>
                  )}
                  {r.groupId && <Users className="size-3" aria-label="Group task" />}
                </span>
              </span>
              <span className="hidden w-44 shrink-0 items-center gap-2 md:flex">
                <UserAvatar name={person.name} src={person.avatar} className="size-6" />
                <span className="min-w-0">
                  <span className="block text-[0.65rem] text-muted-foreground">{person.label}</span>
                  <span className="block truncate text-xs">{person.name}</span>
                </span>
              </span>
              <span className="hidden w-40 shrink-0 text-right sm:block">
                <span className={cn("block text-xs", ds === "overdue" ? "font-medium text-st-overdue" : "text-foreground")}>
                  {view === "deleted" && r.deletedAt ? `Deleted ${relative(r.deletedAt)}` : relative(r.dueAt)}
                </span>
                <span className="block text-[0.7rem] text-muted-foreground">{fmtDateTime(r.dueAt, workspace.timezone)}</span>
              </span>
              <span className="w-24 shrink-0 text-right">
                <StatusBadge status={ds} />
              </span>
            </button>
            <span className="hidden w-20 shrink-0 justify-end gap-1 lg:flex">
              {view !== "deleted" && mine && r.status === "pending" && (
                <Button variant="ghost" size="icon-sm" disabled={busy} aria-label="Start" title="Start" onClick={() => onQuickStatus(r, "in_progress")} className="opacity-0 group-hover:opacity-100 focus:opacity-100">
                  <Play />
                </Button>
              )}
              {view !== "deleted" && mine && r.status !== "completed" && (
                <Button variant="ghost" size="icon-sm" disabled={busy} aria-label="Complete" title="Complete" onClick={() => onQuickStatus(r, "completed")} className="text-st-done opacity-0 group-hover:opacity-100 focus:opacity-100">
                  <CheckCircle2 />
                </Button>
              )}
              {view === "deleted" && <RotateCcw className="size-4 text-muted-foreground" aria-hidden />}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

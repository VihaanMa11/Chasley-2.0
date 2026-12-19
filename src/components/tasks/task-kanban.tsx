"use client";

import { Repeat } from "lucide-react";
import { useState } from "react";
import { UserAvatar } from "@/components/user-avatar";
import { useWorkspace } from "@/components/workspace-context";
import { relative } from "@/lib/time";
import type { GroupBy } from "@/lib/task-query";
import { FREQUENCIES, FREQUENCY_LABEL, PRIORITIES, PRIORITY_LABEL, STATUS_LABEL } from "@/lib/types";
import type { TaskRow } from "@/server/tasks";
import { cn } from "@/lib/utils";
import { CategoryDot, displayStatus, PriorityLabel, STATUS_DOT, StatusBadge, type DisplayStatus } from "./status";
import { useTaskDialog } from "./task-dialog-context";

type Column = { key: string; label: string; dot?: string; rows: TaskRow[] };

function columnsFor(rows: TaskRow[], by: GroupBy, ws: ReturnType<typeof useWorkspace>): Column[] {
  const make = (keys: { key: string; label: string; dot?: string }[], keyOf: (r: TaskRow) => string) =>
    keys.map((k) => ({ ...k, rows: rows.filter((r) => keyOf(r) === k.key) }));
  switch (by) {
    case "status": {
      const keys: DisplayStatus[] = ["overdue", "pending", "in_progress", "completed"];
      return make(keys.map((k) => ({ key: k, label: STATUS_LABEL[k], dot: STATUS_DOT[k] })), (r) => displayStatus(r));
    }
    case "frequency":
      return make(FREQUENCIES.map((f) => ({ key: f, label: FREQUENCY_LABEL[f] })), (r) => r.frequency).filter((c) => c.rows.length);
    case "priority":
      return make(PRIORITIES.map((p) => ({ key: p, label: PRIORITY_LABEL[p] })), (r) => r.priority);
    case "category":
      return make(
        [...ws.categories.map((c) => ({ key: c.id, label: c.name })), { key: "", label: "No category" }],
        (r) => r.categoryId ?? "",
      ).filter((c) => c.rows.length);
    case "assigner":
    case "assignee": {
      const keyOf = (r: TaskRow) => (by === "assigner" ? r.assignerId : r.assigneeId);
      const ids = [...new Set(rows.map(keyOf))];
      return make(
        ids.map((id) => ({ key: id, label: ws.members.find((m) => m.id === id)?.name ?? "Former member" })),
        keyOf,
      );
    }
  }
}

export function TaskKanban({
  rows,
  groupBy,
  onMoveStatus,
}: {
  rows: TaskRow[];
  groupBy: GroupBy;
  onMoveStatus: (row: TaskRow, to: "pending" | "in_progress" | "completed") => void;
}) {
  const ws = useWorkspace();
  const { openTask } = useTaskDialog();
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const cols = columnsFor(rows, groupBy, ws);
  const droppable = groupBy === "status";

  return (
    <div className="flex gap-3 overflow-x-auto pb-3">
      {cols.map((col) => (
        <section
          key={col.key}
          aria-label={col.label}
          onDragOver={(e) => {
            if (!droppable || col.key === "overdue") return;
            e.preventDefault();
            setOver(col.key);
          }}
          onDragLeave={() => setOver(null)}
          onDrop={() => {
            setOver(null);
            const row = rows.find((r) => r.id === dragId);
            if (row && droppable && col.key !== "overdue" && row.status !== col.key)
              onMoveStatus(row, col.key as "pending" | "in_progress" | "completed");
          }}
          className={cn("flex w-72 shrink-0 flex-col rounded-lg bg-muted/50 p-2", over === col.key && "ring-2 ring-primary")}
        >
          <h3 className="flex items-center gap-2 px-1.5 pt-1 pb-2 text-sm font-semibold">
            {col.dot && <span className={cn("size-2 rounded-full", col.dot)} />}
            {col.label}
            <span className="ml-auto rounded bg-background px-1.5 text-xs font-normal text-muted-foreground">{col.rows.length}</span>
          </h3>
          <ul className="flex min-h-24 flex-col gap-2">
            {col.rows.map((r) => {
              const ds = displayStatus(r);
              return (
                <li key={r.id}>
                  <button
                    draggable={droppable}
                    onDragStart={() => setDragId(r.id)}
                    onDragEnd={() => setDragId(null)}
                    onClick={() => openTask(r.seqNo)}
                    className={cn("w-full rounded-md border bg-card p-2.5 text-left shadow-xs hover:border-primary/40", dragId === r.id && "opacity-50")}
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[0.65rem] text-muted-foreground">T-{r.seqNo}</span>
                      {groupBy !== "status" && <StatusBadge status={ds} className="ml-auto" />}
                    </div>
                    <div className="mt-1 line-clamp-2 text-sm font-medium">{r.title}</div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <CategoryDot name={r.categoryName} color={r.categoryColor} />
                      <PriorityLabel priority={r.priority} />
                      {r.frequency !== "once" && <Repeat className="size-3 text-muted-foreground" aria-label={FREQUENCY_LABEL[r.frequency]} />}
                    </div>
                    <div className="mt-2 flex items-center justify-between">
                      <span className={cn("text-xs", ds === "overdue" ? "font-medium text-st-overdue" : "text-muted-foreground")}>{relative(r.dueAt)}</span>
                      <UserAvatar name={r.assigneeName} src={r.assigneeAvatar} className="size-6" />
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {cols.length === 0 && <p className="p-6 text-sm text-muted-foreground">No tasks.</p>}
    </div>
  );
}

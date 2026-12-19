import { cn } from "@/lib/utils";
import { PRIORITY_LABEL, STATUS_LABEL, type Priority, type TaskStatus } from "@/lib/types";

export type DisplayStatus = TaskStatus | "overdue";

export function displayStatus(t: { status: string; dueAt: Date | string }, now = Date.now()): DisplayStatus {
  if (t.status !== "completed" && new Date(t.dueAt).getTime() < now) return "overdue";
  return t.status as TaskStatus;
}

/** For completed tasks: was it done by the due time? */
export function timeliness(t: { status: string; dueAt: Date | string; completedAt: Date | string | null }) {
  if (t.status !== "completed" || !t.completedAt) return null;
  return new Date(t.completedAt).getTime() <= new Date(t.dueAt).getTime() ? "in_time" : "delayed";
}

export const STATUS_STYLE: Record<DisplayStatus, string> = {
  overdue: "bg-st-overdue/12 text-st-overdue ring-st-overdue/25",
  pending: "bg-st-pending/15 text-[color-mix(in_oklch,var(--st-pending),black_25%)] ring-st-pending/30 dark:text-st-pending",
  in_progress: "bg-st-progress/12 text-st-progress ring-st-progress/25",
  completed: "bg-st-done/12 text-[color-mix(in_oklch,var(--st-done),black_15%)] ring-st-done/25 dark:text-st-done",
};

export const STATUS_DOT: Record<DisplayStatus, string> = {
  overdue: "bg-st-overdue",
  pending: "bg-st-pending",
  in_progress: "bg-st-progress",
  completed: "bg-st-done",
};

export function StatusBadge({ status, className }: { status: DisplayStatus; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.7rem] font-medium ring-1 ring-inset", STATUS_STYLE[status], className)}>
      <span className={cn("size-1.5 rounded-full", STATUS_DOT[status])} />
      {STATUS_LABEL[status]}
    </span>
  );
}

const PRIORITY_STYLE: Record<Priority, string> = {
  high: "text-st-overdue",
  medium: "text-[color-mix(in_oklch,var(--st-pending),black_20%)] dark:text-st-pending",
  low: "text-muted-foreground",
};

export function PriorityLabel({ priority, className }: { priority: Priority; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-medium", PRIORITY_STYLE[priority], className)}>
      <svg viewBox="0 0 12 12" className="size-3" aria-hidden>
        <rect x="1" y="7" width="2" height="4" rx="0.5" fill="currentColor" />
        <rect x="5" y="4" width="2" height="7" rx="0.5" fill="currentColor" opacity={priority === "low" ? 0.25 : 1} />
        <rect x="9" y="1" width="2" height="10" rx="0.5" fill="currentColor" opacity={priority === "high" ? 1 : 0.25} />
      </svg>
      {PRIORITY_LABEL[priority]}
    </span>
  );
}

export function CategoryDot({ name, color }: { name: string | null; color: string | null }) {
  if (!name) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span className="size-2 rounded-full" style={{ backgroundColor: color ?? "#94a3b8" }} />
      {name}
    </span>
  );
}

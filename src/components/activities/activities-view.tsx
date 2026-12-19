"use client";

import { Activity, ArrowRight, ChevronLeft, ChevronRight, Loader2, MessageSquare, Paperclip, X } from "lucide-react";
import { DateTime } from "luxon";
import { useMemo } from "react";
import { SearchBox } from "@/components/groups/search-box";
import { NativeSelect } from "@/components/native-select";
import { StatusBadge } from "@/components/tasks/status";
import { useTaskDialog } from "@/components/tasks/task-dialog-context";
import { useQueryParams } from "@/components/tasks/use-query-params";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UserAvatar } from "@/components/user-avatar";
import { useMemberMap, useWorkspace } from "@/components/workspace-context";
import { fmtDateTime, RANGE_LABEL, RANGE_PRESETS, toZoned } from "@/lib/time";
import type { TaskStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { ActivityFilters, ActivityRow } from "@/server/activities";

type Person = { authorId: string; name: string; avatarUrl: string | null; count: number };

const VERB: Record<string, string> = {
  created: "created",
  edited: "edited",
  status: "updated the status of",
  comment: "commented on",
  reopened: "re-opened",
  deleted: "deleted",
  restored: "restored",
  reassigned: "reassigned",
};

export function ActivitiesView({
  rows,
  total,
  page,
  pageSize,
  people,
  filters,
}: {
  rows: ActivityRow[];
  total: number;
  page: number;
  pageSize: number;
  people: Person[];
  filters: ActivityFilters;
}) {
  const { workspace, members } = useWorkspace();
  const { set, pending: navigating } = useQueryParams();
  const q = filters.q ?? "";

  const tz = workspace.timezone;
  const days = useMemo(() => {
    const out: { key: string; items: ActivityRow[] }[] = [];
    for (const r of rows) {
      const key = toZoned(r.createdAt, tz).toISODate()!;
      const last = out[out.length - 1];
      if (last?.key === key) last.items.push(r);
      else out.push({ key, items: [r] });
    }
    return out;
  }, [rows, tz]);

  const anyFilter = filters.range !== "all" || !!filters.authorId || !!q;
  const maxCount = people[0]?.count ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;

  return (
    <div className="space-y-4 pb-16">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Activities</h1>
        <p className="text-sm text-muted-foreground">Every update on the tasks you can see, newest first</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SearchBox
          value={q}
          onCommit={(t) => set({ q: t || null, page: null })}
          placeholder="Task title, T-number or comment"
          label="Search activities"
          className="sm:w-72"
          delay={350}
        />
        <NativeSelect
          aria-label="Date range"
          className="w-[calc(50%-0.25rem)] sm:w-36"
          value={filters.range}
          onChange={(e) => set({ range: e.target.value === "all" ? null : e.target.value, from: null, to: null, page: null })}
        >
          {RANGE_PRESETS.filter((r) => !r.startsWith("next_")).map((r) => (
            <option key={r} value={r}>
              {r === "all" ? "Any time" : RANGE_LABEL[r]}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label="Updated by"
          className="w-[calc(50%-0.25rem)] sm:w-44"
          value={filters.authorId ?? ""}
          onChange={(e) => set({ by: e.target.value || null, page: null })}
        >
          <option value="">Updated by anyone</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </NativeSelect>
        {filters.range === "custom" && (
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <Input
              type="date"
              aria-label="From"
              className="h-8 flex-1 sm:w-38"
              value={filters.from ?? ""}
              max={filters.to}
              onChange={(e) => set({ from: e.target.value || null, page: null })}
            />
            <span className="text-sm text-muted-foreground">to</span>
            <Input
              type="date"
              aria-label="To"
              className="h-8 flex-1 sm:w-38"
              value={filters.to ?? ""}
              min={filters.from}
              onChange={(e) => set({ to: e.target.value || null, page: null })}
            />
          </div>
        )}
        {anyFilter && (
          <Button variant="ghost" size="sm" onClick={() => set({ q: null, range: null, from: null, to: null, by: null, page: null })}>
            <X /> Clear
          </Button>
        )}
        {navigating && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 space-y-4">
          {rows.length === 0 ? (
            <div className="grid place-items-center rounded-lg border border-dashed py-16 text-center">
              <Activity className="size-8 text-muted-foreground" />
              <p className="mt-3 text-sm text-muted-foreground">{anyFilter ? "No updates match these filters." : "No task updates yet."}</p>
            </div>
          ) : (
            days.map((d) => (
              <section key={d.key} aria-label={dayLabel(d.key, tz)}>
                <h2 className="mb-2 text-xs font-medium tracking-wider text-muted-foreground uppercase" suppressHydrationWarning>
                  {dayLabel(d.key, tz)}
                </h2>
                <ul className="divide-y overflow-hidden rounded-lg border bg-card">
                  {d.items.map((r) => (
                    <ActivityItem key={r.id} row={r} tz={tz} />
                  ))}
                </ul>
              </section>
            ))
          )}

          {total > pageSize && (
            <nav className="flex items-center justify-between gap-2" aria-label="Pages">
              <span className="text-xs text-muted-foreground">
                {first}–{Math.min(total, page * pageSize)} of {total}
              </span>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => set({ page: page - 1 <= 1 ? null : String(page - 1) })}>
                  <ChevronLeft /> Newer
                </Button>
                <span className="text-xs text-muted-foreground">
                  Page {page} of {pages}
                </span>
                <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => set({ page: String(page + 1) })}>
                  Older <ChevronRight />
                </Button>
              </div>
            </nav>
          )}
        </div>

        <aside className="rounded-lg border bg-card lg:sticky lg:top-18" aria-label="Updates by person">
          <div className="flex items-baseline justify-between border-b px-4 py-2.5">
            <h2 className="text-sm font-semibold">Updates by person</h2>
            <span className="text-xs text-muted-foreground">{people.reduce((n, p) => n + p.count, 0)}</span>
          </div>
          {people.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">Nobody has updated a task in this period.</p>
          ) : (
            <ul className="max-h-[60svh] overflow-y-auto py-1">
              {people.map((p) => {
                const active = filters.authorId === p.authorId;
                return (
                  <li key={p.authorId}>
                    <button
                      onClick={() => set({ by: active ? null : p.authorId, page: null })}
                      aria-pressed={active}
                      className={cn("flex w-full items-center gap-2.5 px-4 py-2 text-left hover:bg-muted/50", active && "bg-accent/60 hover:bg-accent/60")}
                    >
                      <UserAvatar name={p.name} src={p.avatarUrl} className="size-7" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className={cn("truncate text-sm", active && "font-medium")}>{p.name}</span>
                          <span className="text-sm font-medium tabular-nums">{p.count}</span>
                        </span>
                        <span className="mt-1 block h-1 overflow-hidden rounded-full bg-muted">
                          <span className="block h-full rounded-full bg-primary/70" style={{ width: `${maxCount ? Math.max(4, (p.count / maxCount) * 100) : 0}%` }} />
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}

function dayLabel(iso: string, tz: string) {
  const today = toZoned(new Date(), tz).toISODate();
  const yesterday = toZoned(new Date(), tz).minus({ days: 1 }).toISODate();
  if (iso === today) return "Today";
  if (iso === yesterday) return "Yesterday";
  return DateTime.fromISO(iso).toFormat("ccc, d LLL yyyy");
}

function ActivityItem({ row: r, tz }: { row: ActivityRow; tz: string }) {
  const { openTask } = useTaskDialog();
  const memberMap = useMemberMap();
  const meta = (r.meta ?? {}) as { changed?: unknown; from?: unknown; to?: unknown };
  const changed = Array.isArray(meta.changed) ? meta.changed.filter((c): c is string => typeof c === "string") : [];
  const nameOf = (id: unknown) => (typeof id === "string" ? (memberMap.get(id)?.name ?? "a former member") : "someone");

  return (
    <li>
      <button onClick={() => openTask(r.taskSeqNo)} className="flex w-full items-start gap-3 px-3 py-3 text-left transition-colors hover:bg-muted/50 sm:px-4">
        <UserAvatar name={r.authorName} src={r.authorAvatar} className="mt-0.5 size-8" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm leading-snug">
            <span className="font-medium">{r.authorName}</span> <span className="text-muted-foreground">{VERB[r.kind] ?? "updated"}</span>{" "}
            <span className="font-mono text-xs text-muted-foreground">T-{r.taskSeqNo}</span>{" "}
            <span className={cn("font-medium break-words", r.taskDeleted && "text-muted-foreground line-through decoration-1")}>{r.taskTitle}</span>
          </span>
          {(r.kind === "status" || r.kind === "reopened") && r.statusTo && (
            <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {r.statusFrom && <StatusBadge status={r.statusFrom as TaskStatus} />}
              {r.statusFrom && <ArrowRight className="size-3 text-muted-foreground" aria-label="to" />}
              <StatusBadge status={r.statusTo as TaskStatus} />
            </span>
          )}
          {r.kind === "edited" && changed.length > 0 && (
            <span className="mt-1 block text-xs text-muted-foreground">Changed {changed.join(", ")}</span>
          )}
          {r.kind === "reassigned" && (
            <span className="mt-1 block text-xs text-muted-foreground">
              From {nameOf(meta.from)} to {nameOf(meta.to)}
              {changed.filter((c) => c !== "assignee").length > 0 && `; also changed ${changed.filter((c) => c !== "assignee").join(", ")}`}
            </span>
          )}
          {r.comment && (
            <span className="mt-1.5 flex gap-2 rounded-md bg-muted/60 px-2.5 py-1.5 text-sm">
              <MessageSquare className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <span className="line-clamp-3 break-words whitespace-pre-line">{r.comment}</span>
            </span>
          )}
          {r.attachmentCount > 0 && (
            <span className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Paperclip className="size-3" /> {r.attachmentCount} {r.attachmentCount === 1 ? "attachment" : "attachments"}
            </span>
          )}
        </span>
        <span className="shrink-0 text-right text-xs text-muted-foreground" title={fmtDateTime(r.createdAt, tz)} suppressHydrationWarning>
          {toZoned(r.createdAt, tz).toFormat("h:mm a")}
        </span>
      </button>
    </li>
  );
}

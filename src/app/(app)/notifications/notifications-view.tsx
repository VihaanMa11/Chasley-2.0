"use client";

import { Bell, BellOff, Check, CheckCheck, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useTaskDialog } from "@/components/tasks/task-dialog-context";
import { useQueryParams } from "@/components/tasks/use-query-params";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/user-avatar";
import { useWorkspace } from "@/components/workspace-context";
import { fmtDateTime, relative } from "@/lib/time";
import { NOTIFY_EVENT_LABEL, type NotifyEvent } from "@/lib/types";
import { cn } from "@/lib/utils";
import { markAllNotificationsReadAction, markNotificationReadAction } from "./actions";

type Row = {
  id: string;
  event: string;
  title: string;
  body: string | null;
  createdAt: Date;
  readAt: Date | null;
  seqNo: number | null;
  actorName: string | null;
  actorAvatar: string | null;
};

export function NotificationsView({
  rows,
  total,
  unread,
  page,
  pageSize,
  unreadOnly,
}: {
  rows: Row[];
  total: number;
  unread: number;
  page: number;
  pageSize: number;
  unreadOnly: boolean;
}) {
  const { workspace } = useWorkspace();
  const { openTask } = useTaskDialog();
  const { set, pending: navigating } = useQueryParams();
  const [read, setRead] = useState<Set<string>>(new Set());
  const [rowsSeen, setRowsSeen] = useState(rows);
  const [busy, start] = useTransition();

  // optimistic "read" marks give way to server data once it has caught up
  if (rows !== rowsSeen) {
    setRowsSeen(rows);
    setRead(new Set());
  }

  const isUnread = (n: Row) => !n.readAt && !read.has(n.id);
  const unreadNow = Math.max(0, unread - rows.filter((r) => !r.readAt && read.has(r.id)).length);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;

  const markRead = (n: Row) => {
    if (!isUnread(n)) return;
    setRead((s) => new Set(s).add(n.id));
    markNotificationReadAction(n.id).then((res) => !res.ok && toast.error(res.error));
  };

  const markAll = () =>
    start(async () => {
      setRead(new Set(rows.map((r) => r.id)));
      const res = await markAllNotificationsReadAction();
      if (!res.ok) return void toast.error(res.error);
      toast.success("All caught up");
    });

  return (
    <div className="mx-auto max-w-4xl space-y-4 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">Notifications</h1>
            {unreadNow > 0 && <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">{unreadNow} unread</span>}
          </div>
          <p className="text-sm text-muted-foreground">Updates on tasks you assigned, own or follow</p>
        </div>
        <Button variant="outline" size="sm" onClick={markAll} disabled={unreadNow === 0 || busy}>
          <CheckCheck /> Mark all read
        </Button>
      </div>

      <div className="flex items-center gap-2">
        <div className="flex rounded-md border p-0.5" role="group" aria-label="Show">
          {([
            [false, "All"],
            [true, "Unread"],
          ] as const).map(([value, label]) => (
            <button
              key={label}
              aria-pressed={unreadOnly === value}
              onClick={() => set({ unread: value ? "1" : null, page: null })}
              className={cn("rounded px-3 py-1 text-xs", unreadOnly === value ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
            >
              {label}
            </button>
          ))}
        </div>
        {navigating && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
      </div>

      {rows.length === 0 ? (
        <div className="grid place-items-center rounded-lg border border-dashed py-16 text-center">
          {unreadOnly ? <CheckCheck className="size-8 text-muted-foreground" /> : <BellOff className="size-8 text-muted-foreground" />}
          <p className="mt-3 text-sm text-muted-foreground">{unreadOnly ? "You're all caught up." : "No notifications yet."}</p>
        </div>
      ) : (
        <ul className="divide-y overflow-hidden rounded-lg border bg-card">
          {rows.map((n) => {
            const fresh = isUnread(n);
            const label = NOTIFY_EVENT_LABEL[n.event as NotifyEvent];
            return (
              <li key={n.id} className={cn("flex items-start gap-1 pr-2", fresh && "bg-accent/40")}>
                <button
                  onClick={() => {
                    markRead(n);
                    if (n.seqNo) openTask(n.seqNo);
                  }}
                  className="flex min-w-0 flex-1 items-start gap-3 px-3 py-3 text-left sm:px-4"
                >
                  <span className="mt-3 flex w-2 shrink-0 justify-center">{fresh && <span className="size-2 rounded-full bg-primary" aria-label="Unread" />}</span>
                  {n.actorName ? (
                    <UserAvatar name={n.actorName} src={n.actorAvatar} className="size-8" />
                  ) : (
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                      <Bell className="size-4" />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-sm break-words", fresh ? "font-semibold" : "font-medium")}>{n.title}</span>
                    {n.body && <span className="mt-0.5 line-clamp-2 block text-sm break-words text-muted-foreground">{n.body}</span>}
                    <span className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                      {label && <span>{label}</span>}
                      {label && <span aria-hidden>·</span>}
                      {n.seqNo && <span className="font-mono">T-{n.seqNo}</span>}
                      {n.seqNo && <span aria-hidden>·</span>}
                      <span title={fmtDateTime(n.createdAt, workspace.timezone)} suppressHydrationWarning>
                        {relative(n.createdAt)}
                      </span>
                    </span>
                  </span>
                </button>
                {fresh && (
                  <Button variant="ghost" size="icon-sm" className="mt-2.5" aria-label="Mark as read" title="Mark as read" onClick={() => markRead(n)}>
                    <Check />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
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
  );
}

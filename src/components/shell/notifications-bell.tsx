"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Bell, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { markAllNotificationsRead } from "@/app/(app)/shell-actions";
import { markNotificationReadAction } from "@/app/(app)/notifications/actions";
import { relative } from "@/lib/time";
import { cn } from "@/lib/utils";

type Item = { id: string; title: string; body: string | null; createdAt: string; readAt: string | null; seqNo: number | null };

export function NotificationsBell({ initialUnread }: { initialUnread: number }) {
  const [unread, setUnread] = useState(initialUnread);
  // re-sync when the server sends a fresh count (e.g. after reading items on /notifications)
  const [seen, setSeen] = useState(initialUnread);
  if (initialUnread !== seen) {
    setSeen(initialUnread);
    setUnread(initialUnread);
  }
  const [items, setItems] = useState<Item[] | null>(null);
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  const load = useCallback(async (withItems: boolean) => {
    const res = await fetch(`/api/notifications${withItems ? "?items=1" : ""}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { unread: number; items?: Item[] };
    setUnread(data.unread);
    if (data.items) setItems(data.items);
  }, []);

  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && load(false), 30_000);
    return () => clearInterval(t);
  }, [load]);

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) void load(true);
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`} className="relative">
          <Bell />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[0.6rem] font-semibold text-white">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 p-0">
        <div className="flex items-center justify-between border-b px-4 py-2.5">
          <span className="text-sm font-semibold">Notifications</span>
          <Button
            variant="ghost"
            size="xs"
            disabled={!unread}
            onClick={async () => {
              await markAllNotificationsRead();
              setUnread(0);
              setItems((it) => it?.map((i) => ({ ...i, readAt: i.readAt ?? new Date().toISOString() })) ?? null);
            }}
          >
            <CheckCheck /> Mark all read
          </Button>
        </div>
        <ul className="max-h-[420px] divide-y overflow-y-auto">
          {items === null && <li className="p-4 text-sm text-muted-foreground">Loading…</li>}
          {items?.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">You&apos;re all caught up.</li>}
          {items?.map((n) => (
            <li key={n.id}>
              <Link
                href={n.seqNo ? `${pathname}?task=${n.seqNo}` : "/notifications"}
                onClick={() => {
                  setOpen(false);
                  if (!n.readAt) {
                    setUnread((u) => Math.max(0, u - 1));
                    setItems((it) => it?.map((i) => (i.id === n.id ? { ...i, readAt: new Date().toISOString() } : i)) ?? null);
                    void markNotificationReadAction(n.id);
                  }
                }}
                className={cn("block px-4 py-3 text-sm hover:bg-muted", !n.readAt && "bg-accent/40")}
              >
                <div className={cn("line-clamp-2", !n.readAt && "font-medium")}>{n.title}</div>
                {n.body && <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{n.body}</div>}
                <div className="mt-1 text-[0.7rem] text-muted-foreground">{relative(n.createdAt)}</div>
              </Link>
            </li>
          ))}
        </ul>
        <div className="border-t p-2 text-center">
          <Link href="/notifications" onClick={() => setOpen(false)} className="text-xs font-medium text-primary hover:underline">
            See all
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}

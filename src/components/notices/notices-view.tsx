"use client";

import { CheckCheck, ChevronDown, Loader2, Megaphone, MoreHorizontal, Pencil, Pin, PinOff, Plus, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  createNoticeAction,
  deleteNoticeAction,
  markAllNoticesReadAction,
  markNoticeReadAction,
  setNoticePinnedAction,
  updateNoticeAction,
} from "@/app/(app)/notices/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { UserAvatar } from "@/components/user-avatar";
import { useWorkspace } from "@/components/workspace-context";
import { fmtDateTime, relative } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { NoticeRow } from "@/server/notices";

export function NoticesView({ rows, canPost }: { rows: NoticeRow[]; canPost: boolean }) {
  const { workspace } = useWorkspace();
  const [read, setRead] = useState<Set<string>>(new Set());
  const [rowsSeen, setRowsSeen] = useState(rows);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<{ open: boolean; notice: NoticeRow | null }>({ open: false, notice: null });
  const [deleting, setDeleting] = useState<NoticeRow | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, start] = useTransition();

  // optimistic "read" marks give way to server data once it has caught up
  if (rows !== rowsSeen) {
    setRowsSeen(rows);
    setRead(new Set());
  }

  const isUnread = (n: NoticeRow) => n.unread && !read.has(n.id);
  const unread = rows.filter(isUnread).length;

  const toggle = (n: NoticeRow) => {
    const opening = !open.has(n.id);
    setOpen((s) => {
      const next = new Set(s);
      if (opening) next.add(n.id);
      else next.delete(n.id);
      return next;
    });
    if (opening && isUnread(n)) {
      setRead((s) => new Set(s).add(n.id));
      markNoticeReadAction(n.id).then((res) => !res.ok && toast.error(res.error));
    }
  };

  const markAll = () =>
    start(async () => {
      setRead(new Set(rows.map((r) => r.id)));
      const res = await markAllNoticesReadAction();
      if (!res.ok) return void toast.error(res.error);
      toast.success("All notices marked as read");
    });

  const pin = (n: NoticeRow) =>
    start(async () => {
      const res = await setNoticePinnedAction(n.id, !n.pinned);
      if (!res.ok) return void toast.error(res.error);
      toast.success(n.pinned ? "Unpinned" : "Pinned to the top");
    });

  return (
    <div className="mx-auto max-w-4xl space-y-4 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">Notices</h1>
            {unread > 0 && (
              <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground" aria-live="polite">
                {unread} unread
              </span>
            )}
          </div>
          <p className="text-sm text-muted-foreground">Announcements for everyone in the workspace</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={markAll} disabled={unread === 0 || busy}>
            <CheckCheck /> Mark all read
          </Button>
          {canPost && (
            <Button size="sm" onClick={() => setEditing({ open: true, notice: null })}>
              <Plus /> Post notice
            </Button>
          )}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="grid place-items-center rounded-lg border border-dashed py-16 text-center">
          <Megaphone className="size-8 text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">
            {canPost ? "Nothing posted yet. Post the first notice for your team." : "Nothing has been posted yet."}
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {rows.map((n) => {
            const expanded = open.has(n.id);
            const fresh = isUnread(n);
            return (
              <li
                key={n.id}
                className={cn("rounded-lg border bg-card transition-colors", n.pinned && "border-primary/35 bg-primary/[0.03]", fresh && "shadow-xs")}
              >
                <div className="flex items-start gap-2 p-3 sm:p-4">
                  <button
                    onClick={() => toggle(n)}
                    aria-expanded={expanded}
                    aria-controls={`notice-${n.id}`}
                    className="flex min-w-0 flex-1 items-start gap-3 text-left"
                  >
                    <span className="mt-1.5 flex w-2 shrink-0 justify-center">
                      {fresh && <span className="size-2 rounded-full bg-primary" aria-label="Unread" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        {n.pinned && <Pin className="size-3.5 shrink-0 fill-primary/20 text-primary" aria-label="Pinned" />}
                        <span className={cn("text-sm break-words", fresh ? "font-semibold" : "font-medium")}>{n.title}</span>
                      </span>
                      {!expanded && <span className="mt-0.5 line-clamp-1 text-sm text-muted-foreground">{n.body}</span>}
                      <span className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <UserAvatar name={n.authorName || "Former member"} src={n.authorAvatar} className="size-5" />
                        <span className="truncate">{n.authorName || "Former member"}</span>
                        <span aria-hidden>·</span>
                        <span className="shrink-0" title={fmtDateTime(n.createdAt, workspace.timezone)} suppressHydrationWarning>
                          {relative(n.createdAt)}
                        </span>
                      </span>
                    </span>
                    <ChevronDown className={cn("mt-1 size-4 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-180")} />
                  </button>
                  {n.canManage && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`Options for ${n.title}`}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => pin(n)}>
                          {n.pinned ? <PinOff /> : <Pin />} {n.pinned ? "Unpin" : "Pin to top"}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setEditing({ open: true, notice: n })}>
                          <Pencil /> Edit
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={() => (setDeleting(n), setDeleteOpen(true))}>
                          <Trash2 /> Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
                {expanded && (
                  <div id={`notice-${n.id}`} className="border-t px-3 py-3 pl-8 text-sm leading-relaxed break-words whitespace-pre-wrap sm:px-4 sm:pl-9">
                    {n.body}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={editing.open} onOpenChange={(o) => setEditing((e) => ({ ...e, open: o }))}>
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
          <NoticeForm key={editing.notice?.id ?? "new"} notice={editing.notice} onClose={() => setEditing((e) => ({ ...e, open: false }))} />
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting?.title}”?</AlertDialogTitle>
            <AlertDialogDescription>The notice is removed for everyone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={() =>
                deleting &&
                start(async () => {
                  const res = await deleteNoticeAction(deleting.id);
                  if (!res.ok) return void toast.error(res.error);
                  toast.success("Notice deleted");
                  setDeleteOpen(false);
                })
              }
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** The post / edit form. It mounts each time the dialog opens, so it starts from the notice's current values. */
function NoticeForm({ notice, onClose }: { notice: NoticeRow | null; onClose: () => void }) {
  const [title, setTitle] = useState(notice?.title ?? "");
  const [body, setBody] = useState(notice?.body ?? "");
  const [pinned, setPinned] = useState(notice?.pinned ?? false);
  const [pending, start] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const input = { title, body, pinned };
    start(async () => {
      const res = notice ? await updateNoticeAction(notice.id, input) : await createNoticeAction(input);
      if (!res.ok) return void toast.error(res.error);
      toast.success(notice ? "Notice saved" : "Notice posted");
      onClose();
    });
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{notice ? "Edit notice" : "Post a notice"}</DialogTitle>
        <DialogDescription>Everyone in the workspace can read it.</DialogDescription>
      </DialogHeader>
      <form id="notice-form" onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="n-title">Title *</Label>
          <Input id="n-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required autoFocus />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="n-body">Message *</Label>
          <Textarea id="n-body" rows={8} value={body} onChange={(e) => setBody(e.target.value)} maxLength={10_000} required />
        </div>
        <label className="flex items-start justify-between gap-4 rounded-lg border px-3 py-2.5">
          <span>
            <span className="block text-sm font-medium">Pin to top</span>
            <span className="block text-xs text-muted-foreground">Pinned notices stay above newer ones.</span>
          </span>
          <Switch checked={pinned} onCheckedChange={setPinned} aria-label="Pin to top" className="mt-0.5" />
        </label>
      </form>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" form="notice-form" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          {notice ? "Save changes" : "Post notice"}
        </Button>
      </DialogFooter>
    </>
  );
}

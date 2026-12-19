"use client";

import {
  CheckCircle2,
  CircleDot,
  CornerDownRight,
  FileStack,
  FileText,
  Link2,
  Loader2,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  addChecklistItemsAction,
  addCommentAction,
  changeStatusAction,
  deleteTasksAction,
  getTaskDetailAction,
  removeChecklistItemAction,
  restoreTasksAction,
  setChecklistItemAction,
  stopSeriesAction,
} from "@/app/(app)/tasks/actions";
import { createTemplateFromTaskAction } from "@/app/(app)/tasks/templates/actions";
import { MultiSelect } from "@/components/multi-select";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { UserAvatar } from "@/components/user-avatar";
import { useWorkspace } from "@/components/workspace-context";
import { describeRule } from "@/lib/recurrence";
import { fmtDateTime, relative, splitZoned } from "@/lib/time";
import { STATUS_LABEL, type AttachmentInput, type TaskStatus } from "@/lib/types";
import type { TaskDetail } from "@/server/tasks";
import { cn } from "@/lib/utils";
import { AttachmentChips, AttachmentsEditor } from "./attachments-editor";
import { CategoryDot, displayStatus, PriorityLabel, StatusBadge, timeliness } from "./status";
import { useTaskDialog } from "./task-dialog-context";

const fileHref = (key: string) => `/api/files/${key}`;

function Attachment({ a }: { a: TaskDetail["attachments"][number] }) {
  if (a.kind === "image" && a.storageKey)
    return (
      <a href={fileHref(a.storageKey)} target="_blank" rel="noreferrer" className="block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={fileHref(a.storageKey)} alt={a.name} className="h-24 w-32 rounded-md border object-cover" />
      </a>
    );
  if (a.kind === "voice" && a.storageKey) return <audio controls preload="none" src={fileHref(a.storageKey)} className="h-9 max-w-full" />;
  const href = a.kind === "link" ? a.url! : fileHref(a.storageKey!);
  const Icon = a.kind === "link" ? Link2 : FileText;
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className="inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-xs hover:bg-muted">
      <Icon className="size-3.5 shrink-0" />
      <span className="truncate">{a.name}</span>
    </a>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[0.7rem] font-medium tracking-wide text-muted-foreground uppercase">{label}</dt>
      <dd className="mt-0.5 truncate text-sm">{children}</dd>
    </div>
  );
}

function Person({ p }: { p?: { firstName: string; lastName: string; avatarUrl: string | null } }) {
  if (!p) return <>—</>;
  const name = `${p.firstName} ${p.lastName}`.trim();
  return (
    <span className="inline-flex items-center gap-1.5">
      <UserAvatar name={name} src={p.avatarUrl} className="size-5" />
      {name}
    </span>
  );
}

const UPDATE_TEXT: Record<string, string> = {
  created: "created the task",
  edited: "edited the task",
  comment: "commented",
  status: "changed the status",
  reopened: "re-opened the task",
  deleted: "deleted the task",
  restored: "restored the task",
  reassigned: "reassigned the task",
};

function CompleteDialog({
  open,
  onClose,
  onSubmit,
  pending,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (comment: string, att: AttachmentInput[]) => void;
  pending: boolean;
}) {
  const { settings } = useWorkspace();
  const [comment, setComment] = useState("");
  const [att, setAtt] = useState<AttachmentInput[]>([]);
  const needs = [settings.remarksRequired && "a remark", settings.attachmentRequired && "a file", settings.imageRequired && "a photo"].filter(Boolean);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Complete task</DialogTitle>
          <DialogDescription>Your workspace asks for {needs.join(", ")} when completing a task.</DialogDescription>
        </DialogHeader>
        <Textarea placeholder="Remarks" value={comment} onChange={(e) => setComment(e.target.value)} rows={3} aria-label="Remarks" />
        <AttachmentsEditor value={att} onChange={setAtt} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={pending} onClick={() => onSubmit(comment, att)}>
            {pending && <Loader2 className="animate-spin" />} Complete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TaskDrawer({ taskRef, onClose }: { taskRef: string | null; onClose: () => void }) {
  const ws = useWorkspace();
  const tz = ws.workspace.timezone;
  const { openEdit, openCreate, openTask } = useTaskDialog();
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [comment, setComment] = useState("");
  const [mentions, setMentions] = useState<string[]>([]);
  const [att, setAtt] = useState<AttachmentInput[]>([]);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [newItem, setNewItem] = useState("");
  const composerRef = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async (ref: string) => {
    const res = await getTaskDetailAction(ref);
    if (res.ok) {
      setDetail(res.data);
      setError(null);
    } else setError(res.error);
  }, []);

  // a different task was opened: clear the previous one (adjusting state during render), then fetch
  const [prevRef, setPrevRef] = useState(taskRef);
  if (taskRef !== prevRef) {
    setPrevRef(taskRef);
    setDetail(null);
    setError(null);
    setComment("");
    setMentions([]);
    setAtt([]);
  }
  useEffect(() => {
    if (!taskRef) return;
    let live = true;
    getTaskDetailAction(taskRef).then((res) => {
      if (!live) return;
      if (res.ok) setDetail(res.data);
      else setError(res.error);
    });
    return () => {
      live = false;
    };
  }, [taskRef]);

  const act = (fn: () => Promise<{ ok: boolean; error?: string }>, success?: string) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) return void toast.error(res.error ?? "Failed");
      if (success) toast.success(success);
      if (taskRef) await load(taskRef);
    });

  const t = detail?.task;
  const ds = t ? displayStatus(t) : null;
  const needsExtras = ws.settings.remarksRequired || ws.settings.attachmentRequired || ws.settings.imageRequired;
  const setStatus = (to: TaskStatus) => {
    if (!t) return;
    if (to === "completed" && needsExtras) return setCompleteOpen(true);
    act(() => changeStatusAction(t.id, to), `Marked ${STATUS_LABEL[to].toLowerCase()}`);
  };
  const memberOptions = ws.members.map((m) => ({ value: m.id, label: m.name }));
  const taskAttachments = detail?.attachments.filter((a) => !a.updateId) ?? [];
  const updateAttachments = (id: string) => detail?.attachments.filter((a) => a.updateId === id) ?? [];
  const done = detail?.checklist.filter((c) => c.done).length ?? 0;

  return (
    <Sheet open={!!taskRef} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-xl" showCloseButton={false}>
        {!detail && !error && (
          <div className="space-y-4 p-6">
            <SheetTitle className="sr-only">Loading task</SheetTitle>
            <Skeleton className="h-6 w-24" />
            <Skeleton className="h-8 w-3/4" />
            <Skeleton className="h-40 w-full" />
          </div>
        )}
        {error && (
          <div className="space-y-3 p-6">
            <SheetTitle>Can&apos;t open this task</SheetTitle>
            <SheetDescription>{error}</SheetDescription>
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
          </div>
        )}
        {detail && t && ds && (
          <>
            <div className="sticky top-0 z-10 border-b bg-background/95 px-5 pt-4 pb-3 backdrop-blur">
              <div className="flex items-center gap-2">
                <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs">T-{t.seqNo}</span>
                <StatusBadge status={ds} />
                {timeliness(t) && (
                  <span className={cn("text-xs font-medium", timeliness(t) === "in_time" ? "text-st-done" : "text-st-overdue")}>
                    {timeliness(t) === "in_time" ? "In time" : "Delayed"}
                  </span>
                )}
                {t.deletedAt && <span className="rounded bg-destructive/10 px-1.5 py-0.5 text-xs text-destructive">Deleted</span>}
                <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label="Close" onClick={onClose}>
                  <X />
                </Button>
              </div>
              <SheetTitle className="mt-2 text-lg leading-snug">{t.title}</SheetTitle>
              <SheetDescription className="sr-only">Task details</SheetDescription>
              {detail.parent && (
                <button onClick={() => openTask(detail.parent!.seqNo)} className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                  <CornerDownRight className="size-3" /> Sub task of T-{detail.parent.seqNo} {detail.parent.title}
                </button>
              )}
              <div className="mt-3 flex flex-wrap gap-1.5">
                {t.deletedAt ? (
                  detail.permissions.delete && (
                    <Button size="sm" variant="outline" disabled={pending} onClick={() => act(() => restoreTasksAction([t.id]), "Task restored")}>
                      <RotateCcw /> Restore
                    </Button>
                  )
                ) : (
                  <>
                    {detail.permissions.update && t.status === "pending" && (
                      <Button size="sm" variant="outline" disabled={pending} onClick={() => setStatus("in_progress")}>
                        <Play /> Start
                      </Button>
                    )}
                    {detail.permissions.update && t.status !== "completed" && (
                      <Button size="sm" disabled={pending} onClick={() => setStatus("completed")}>
                        <CheckCircle2 /> Complete
                      </Button>
                    )}
                    {detail.permissions.update && t.status === "completed" && (
                      <Button size="sm" variant="outline" disabled={pending} onClick={() => setStatus("pending")}>
                        <RotateCcw /> Re-open
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => composerRef.current?.focus()}>
                      <MessageSquare /> Comment
                    </Button>
                    {detail.permissions.subtask && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openCreate({ parentTaskId: t.id, categoryId: t.categoryId, assigneeIds: [t.assigneeId] }, `T-${t.seqNo} ${t.title}`)}
                      >
                        <Plus /> Sub task
                      </Button>
                    )}
                    {detail.permissions.edit && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          const { date, time } = splitZoned(new Date(t.dueAt), tz);
                          openEdit({
                            kind: "edit",
                            taskId: t.id,
                            seqNo: t.seqNo,
                            repeating: !!detail.series?.active,
                            initial: {
                              title: t.title,
                              description: t.description ?? "",
                              assigneeIds: [t.assigneeId],
                              dueDate: date,
                              dueTime: time,
                              priority: t.priority,
                              categoryId: t.categoryId,
                              watcherIds: detail.watchers.map((w) => w.id),
                              tagIds: detail.tags.map((x) => x.id),
                              checklist: [],
                              reminders: detail.reminders
                                .filter((r) => !r.sentAt)
                                .map((r) => ({ channel: r.channel, amount: r.amount, unit: r.unit, direction: r.direction as "before" | "after" })),
                              repeat: null,
                              endDate: null,
                              groupId: t.groupId,
                              parentTaskId: t.parentTaskId,
                              attachments: [],
                            },
                          });
                        }}
                      >
                        <Pencil /> Edit
                      </Button>
                    )}
                    {ws.perms["template.create"] === true && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() => act(() => createTemplateFromTaskAction(t.id), "Saved as a template (see Tasks → Templates)")}
                      >
                        <FileStack /> Save as template
                      </Button>
                    )}
                    {detail.permissions.delete && (
                      <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setConfirmDelete(true)}>
                        <Trash2 /> Delete
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="space-y-6 px-5 py-5">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                <Field label="Assigned to">
                  <Person p={detail.assignee} />
                </Field>
                <Field label="Assigned by">
                  <Person p={detail.assigner} />
                </Field>
                <Field label="Due">
                  <span className={cn(ds === "overdue" && "font-medium text-st-overdue")}>
                    {fmtDateTime(t.dueAt, tz)} <span className="text-xs text-muted-foreground">({relative(t.dueAt)})</span>
                  </span>
                </Field>
                <Field label="Created">{fmtDateTime(t.createdAt, tz)}</Field>
                <Field label="Category">{detail.category ? <CategoryDot name={detail.category.name} color={detail.category.color} /> : "—"}</Field>
                <Field label="Priority">
                  <PriorityLabel priority={t.priority} />
                </Field>
                {t.completedAt && <Field label="Completed">{fmtDateTime(t.completedAt, tz)}</Field>}
                {detail.series && (
                  <Field label="Repeats">
                    <span className="inline-flex items-center gap-1" title={describeRule(detail.series.rule, detail.series.endDate)}>
                      <Repeat className="size-3.5" />
                      {detail.series.active ? describeRule(detail.series.rule, detail.series.endDate) : "Stopped"}
                    </span>
                  </Field>
                )}
                {detail.watchers.length > 0 && (
                  <Field label="In loop">
                    <span className="flex -space-x-1.5">
                      {detail.watchers.map((w) => (
                        <UserAvatar key={w.id} name={`${w.firstName} ${w.lastName}`} src={w.avatarUrl} className="size-6 ring-2 ring-background" />
                      ))}
                    </span>
                  </Field>
                )}
                {detail.tags.length > 0 && (
                  <Field label="Tags">
                    <span className="flex flex-wrap gap-1">
                      {detail.tags.map((tg) => (
                        <span key={tg.id} className="rounded px-1.5 py-0.5 text-xs" style={{ backgroundColor: `${tg.color}22`, color: tg.color }}>
                          {tg.name}
                        </span>
                      ))}
                    </span>
                  </Field>
                )}
              </dl>
              {detail.series?.active && detail.permissions.edit && (
                <Button variant="link" size="xs" className="-mt-3 px-0" onClick={() => act(() => stopSeriesAction(t.id), "Repeating stopped")}>
                  Stop repeating this task
                </Button>
              )}

              {t.description && (
                <section>
                  <h3 className="mb-1.5 text-sm font-semibold">Description</h3>
                  <p className="text-sm whitespace-pre-wrap text-foreground/90">{t.description}</p>
                </section>
              )}

              {taskAttachments.length > 0 && (
                <section>
                  <h3 className="mb-2 text-sm font-semibold">Attachments</h3>
                  <div className="flex flex-wrap gap-2">
                    {taskAttachments.map((a) => (
                      <Attachment key={a.id} a={a} />
                    ))}
                  </div>
                </section>
              )}

              <section>
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                  Checklist
                  {detail.checklist.length > 0 && (
                    <span className="text-xs font-normal text-muted-foreground">
                      {done}/{detail.checklist.length}
                    </span>
                  )}
                </h3>
                {detail.checklist.length > 0 && (
                  <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full bg-st-done transition-all" style={{ width: `${(done / detail.checklist.length) * 100}%` }} />
                  </div>
                )}
                <ul className="space-y-1">
                  {detail.checklist.map((c) => (
                    <li key={c.id} className="group flex items-center gap-2 rounded px-1 py-0.5 hover:bg-muted/60">
                      <Checkbox
                        id={`ci-${c.id}`}
                        checked={c.done}
                        disabled={!detail.permissions.update || pending}
                        onCheckedChange={(v) => {
                          // optimistic: tick immediately, then save
                          setDetail((d) => d && { ...d, checklist: d.checklist.map((x) => (x.id === c.id ? { ...x, done: v === true } : x)) });
                          act(() => setChecklistItemAction(c.id, v === true));
                        }}
                      />
                      <label htmlFor={`ci-${c.id}`} className={cn("flex-1 text-sm", c.done && "text-muted-foreground line-through")}>
                        {c.text}
                      </label>
                      {detail.permissions.update && (
                        <button aria-label="Remove item" className="opacity-0 group-hover:opacity-100" onClick={() => act(() => removeChecklistItemAction(c.id))}>
                          <X className="size-3.5 text-muted-foreground" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
                {detail.permissions.update && !t.deletedAt && (
                  <form
                    className="mt-1.5 flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!newItem.trim()) return;
                      const text = newItem;
                      setNewItem("");
                      act(() => addChecklistItemsAction(t.id, [text]));
                    }}
                  >
                    <Input value={newItem} onChange={(e) => setNewItem(e.target.value)} placeholder="Add a checklist item" className="h-8" aria-label="New checklist item" />
                    <Button size="sm" variant="outline" type="submit">
                      Add
                    </Button>
                  </form>
                )}
              </section>

              {(detail.subtasks.length > 0 || detail.permissions.subtask) && (
                <section>
                  <h3 className="mb-2 text-sm font-semibold">
                    Sub tasks {detail.subtasks.length > 0 && <span className="text-xs font-normal text-muted-foreground">{detail.subtasks.length}</span>}
                  </h3>
                  {detail.subtasks.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No sub tasks.</p>
                  ) : (
                    <ul className="divide-y rounded-md border">
                      {detail.subtasks.map((s) => (
                        <li key={s.id}>
                          <button onClick={() => openTask(s.seqNo)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted">
                            <span className="font-mono text-xs text-muted-foreground">T-{s.seqNo}</span>
                            <span className="flex-1 truncate">{s.title}</span>
                            <StatusBadge status={displayStatus(s)} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}

              <section>
                <h3 className="mb-3 text-sm font-semibold">Updates</h3>
                {!t.deletedAt && (
                  <div className="mb-5 space-y-2 rounded-lg border p-3">
                    <Textarea
                      ref={composerRef}
                      rows={2}
                      placeholder="Write an update or comment…"
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      aria-label="Comment"
                    />
                    <MultiSelect options={memberOptions} value={mentions} onChange={setMentions} placeholder="@ Mention people (optional)" />
                    <AttachmentsEditor value={att} onChange={setAtt} />
                    <div className="flex justify-end">
                      <Button
                        size="sm"
                        disabled={pending || (!comment.trim() && !att.length)}
                        onClick={() =>
                          act(async () => {
                            const r = await addCommentAction(t.id, { comment, mentionIds: mentions, attachments: att });
                            if (r.ok) {
                              setComment("");
                              setMentions([]);
                              setAtt([]);
                            }
                            return r;
                          }, "Comment added")
                        }
                      >
                        {pending && <Loader2 className="animate-spin" />} Post update
                      </Button>
                    </div>
                  </div>
                )}
                <ol className="relative space-y-4 border-l pl-5">
                  {detail.updates.map((u) => (
                    <li key={u.id} className="relative">
                      <span className="absolute top-1 -left-[1.6rem] grid size-4 place-items-center rounded-full bg-background">
                        <CircleDot className="size-3.5 text-muted-foreground" />
                      </span>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                        <UserAvatar name={u.authorName} src={u.authorAvatar} className="size-5" />
                        <span className="font-medium">{u.authorName}</span>
                        <span className="text-muted-foreground">{UPDATE_TEXT[u.kind] ?? u.kind}</span>
                        {u.statusTo && u.kind !== "created" && <StatusBadge status={u.statusTo} />}
                        <span className="text-xs text-muted-foreground" title={fmtDateTime(u.createdAt, tz)}>
                          {relative(u.createdAt)}
                        </span>
                      </div>
                      {Array.isArray((u.meta as { changed?: string[] } | null)?.changed) && (
                        <p className="mt-0.5 text-xs text-muted-foreground">Changed: {(u.meta as { changed: string[] }).changed.join(", ")}</p>
                      )}
                      {u.comment && <p className="mt-1 text-sm whitespace-pre-wrap">{u.comment}</p>}
                      {u.mentions.length > 0 && (
                        <p className="mt-1 text-xs text-primary">
                          {u.mentions.map((id) => "@" + (ws.members.find((m) => m.id === id)?.name ?? "someone")).join(" ")}
                        </p>
                      )}
                      {updateAttachments(u.id).length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {updateAttachments(u.id).map((a) => (
                            <Attachment key={a.id} a={a} />
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
            </div>

            <CompleteDialog
              open={completeOpen}
              pending={pending}
              onClose={() => setCompleteOpen(false)}
              onSubmit={(c, a) =>
                act(async () => {
                  const r = await changeStatusAction(t.id, "completed", { comment: c, attachments: a });
                  if (r.ok) setCompleteOpen(false);
                  return r;
                }, "Marked completed")
              }
            />
            <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete T-{t.seqNo}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    It moves to Deleted Tasks, where it can be restored.
                    {detail.series?.active && " This task repeats: you can also stop future repeats."}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  {detail.series?.active && (
                    <AlertDialogAction
                      className="bg-destructive/10 text-destructive hover:bg-destructive/20"
                      onClick={() => act(async () => { const r = await deleteTasksAction([t.id], true); if (r.ok) onClose(); return r; }, "Deleted and stopped repeating")}
                    >
                      Delete and stop repeats
                    </AlertDialogAction>
                  )}
                  <AlertDialogAction
                    onClick={() => act(async () => { const r = await deleteTasksAction([t.id]); if (r.ok) onClose(); return r; }, "Task deleted")}
                  >
                    Delete
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

export { AttachmentChips };

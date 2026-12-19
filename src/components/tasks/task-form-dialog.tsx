"use client";

import { ChevronDown, ListChecks, Loader2, Plus, Trash2 } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { createTaskAction, updateTaskAction } from "@/app/(app)/tasks/actions";
import { MultiSelect, type Option } from "@/components/multi-select";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useWorkspace } from "@/components/workspace-context";
import { PRIORITIES, PRIORITY_LABEL, ROLE_LABEL, type AttachmentInput, type Priority, type ReminderInput, type RepeatRule } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AttachmentsEditor } from "./attachments-editor";
import { RemindersEditor } from "./reminders-editor";
import { RepeatEditor } from "./repeat-editor";

export type TaskFormValues = {
  title: string;
  description: string;
  assigneeIds: string[];
  dueDate: string;
  dueTime: string;
  priority: Priority;
  categoryId: string | null;
  watcherIds: string[];
  tagIds: string[];
  checklist: string[];
  reminders: ReminderInput[];
  repeat: RepeatRule | null;
  endDate: string | null;
  groupId: string | null;
  parentTaskId: string | null;
  attachments: AttachmentInput[];
};

export type TaskFormMode =
  | { kind: "create"; initial?: Partial<TaskFormValues>; parentLabel?: string }
  | { kind: "edit"; taskId: string; seqNo: number; initial: TaskFormValues; repeating: boolean };

function localToday(tz: string, offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 864e5);
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

function defaults(tz: string, reminders: ReminderInput[]): TaskFormValues {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hour12: false }).format(new Date()));
  return {
    title: "",
    description: "",
    assigneeIds: [],
    dueDate: localToday(tz, hour >= 17 ? 1 : 0),
    dueTime: "18:00",
    priority: "high",
    categoryId: null,
    watcherIds: [],
    tagIds: [],
    checklist: [],
    reminders,
    repeat: null,
    endDate: null,
    groupId: null,
    parentTaskId: null,
    attachments: [],
  };
}

function Section({ title, children, defaultOpen = false, badge }: { title: string; children: React.ReactNode; defaultOpen?: boolean; badge?: string }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-lg border">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium">
        {title}
        {badge && <span className="rounded bg-secondary px-1.5 py-0.5 text-[0.7rem] font-normal text-muted-foreground">{badge}</span>}
        <ChevronDown className={cn("ml-auto size-4 transition-transform", open && "rotate-180")} />
      </button>
      {open && <div className="border-t px-3 py-3">{children}</div>}
    </div>
  );
}

export function TaskFormDialog({ mode, onClose }: { mode: TaskFormMode | null; onClose: () => void }) {
  const ws = useWorkspace();
  const [v, setV] = useState<TaskFormValues>(() => defaults(ws.workspace.timezone, ws.settings.defaultReminders));
  const [assignMore, setAssignMore] = useState(false);
  const [applyToSeries, setApplyToSeries] = useState(true);
  const [pending, start] = useTransition();
  const [newItem, setNewItem] = useState("");

  // Reset only when the dialog is (re)opened: background refreshes must not wipe what the user typed.
  const [prevMode, setPrevMode] = useState(mode);
  if (mode !== prevMode) {
    setPrevMode(mode);
    if (mode) {
      setV({ ...defaults(ws.workspace.timezone, ws.settings.defaultReminders), ...(mode.initial ?? {}) });
      setNewItem("");
    }
  }

  const set = <K extends keyof TaskFormValues>(k: K, val: TaskFormValues[K]) => setV((p) => ({ ...p, [k]: val }));

  const memberOptions: Option[] = useMemo(
    () => ws.members.filter((m) => m.taskAccess).map((m) => ({ value: m.id, label: m.id === ws.me.id ? `${m.name} (me)` : m.name, hint: ROLE_LABEL[m.role] })),
    [ws.members, ws.me.id],
  );
  const catOptions: Option[] = ws.categories.map((c) => ({ value: c.id, label: c.name, color: c.color }));
  const tagOptions: Option[] = ws.tags.map((t) => ({ value: t.id, label: t.name, color: t.color }));
  const editing = mode?.kind === "edit";

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mode) return;
    const checklist = newItem.trim() ? [...v.checklist, newItem.trim()] : v.checklist;
    start(async () => {
      if (mode.kind === "create") {
        const res = await createTaskAction({ ...v, checklist, description: v.description || null });
        if (!res.ok) return void toast.error(res.error);
        toast.success(res.data.length > 1 ? `${res.data.length} tasks created` : `Task T-${res.data[0]} created`);
        if (assignMore) {
          setV((p) => ({ ...p, title: "", description: "", checklist: [], attachments: [] }));
          setNewItem("");
        } else onClose();
      } else {
        const res = await updateTaskAction(mode.taskId, {
          title: v.title,
          description: v.description || null,
          assigneeId: v.assigneeIds[0],
          dueDate: v.dueDate,
          dueTime: v.dueTime,
          priority: v.priority,
          categoryId: v.categoryId,
          watcherIds: v.watcherIds,
          tagIds: v.tagIds,
          groupId: v.groupId,
          reminders: v.reminders,
          applyToSeries: mode.repeating && applyToSeries,
        });
        if (!res.ok) return void toast.error(res.error);
        toast.success(`T-${mode.seqNo} updated`);
        onClose();
      }
    });
  };

  return (
    <Dialog open={!!mode} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit T-${mode.seqNo}` : mode?.kind === "create" && mode.parentLabel ? "Add sub task" : "Assign a new task"}</DialogTitle>
          <DialogDescription>
            {mode?.kind === "create" && mode.parentLabel ? `Under ${mode.parentLabel}` : "Fields marked * are required."}
          </DialogDescription>
        </DialogHeader>
        <form id="task-form" onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="t-title">Title *</Label>
            <Input id="t-title" value={v.title} onChange={(e) => set("title", e.target.value)} required maxLength={300} autoFocus />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="t-desc">Description</Label>
            <Textarea id="t-desc" rows={3} value={v.description} onChange={(e) => set("description", e.target.value)} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="t-assignees">{editing ? "Assigned to *" : "Assign to *"}</Label>
              <MultiSelect
                id="t-assignees"
                single={editing}
                allowClear={!editing}
                options={memberOptions}
                value={v.assigneeIds}
                onChange={(x) => set("assigneeIds", x)}
                placeholder="Choose people"
              />
              {!editing && v.assigneeIds.length > 1 && (
                <p className="text-xs text-muted-foreground">Each person gets their own copy of the task.</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="t-watchers">In loop</Label>
              <MultiSelect id="t-watchers" options={memberOptions} value={v.watcherIds} onChange={(x) => set("watcherIds", x)} placeholder="Keep others updated" />
            </div>
            <div className="grid grid-cols-[1fr_7rem] gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="t-date">{v.repeat ? "Start date *" : "Due date *"}</Label>
                <Input id="t-date" type="date" value={v.dueDate} onChange={(e) => set("dueDate", e.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="t-time">Time *</Label>
                <Input id="t-time" type="time" value={v.dueTime} onChange={(e) => set("dueTime", e.target.value)} required />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label id="t-priority">Priority</Label>
              <div role="radiogroup" aria-labelledby="t-priority" className="grid grid-cols-3 gap-1 rounded-md border p-0.5">
                {PRIORITIES.map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="radio"
                    aria-checked={v.priority === p}
                    onClick={() => set("priority", p)}
                    className={cn(
                      "h-8 rounded text-sm transition-colors",
                      v.priority === p ? "bg-primary font-medium text-primary-foreground" : "text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {PRIORITY_LABEL[p]}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="t-cat">Category</Label>
              <MultiSelect id="t-cat" single options={catOptions} value={v.categoryId ? [v.categoryId] : []} onChange={(x) => set("categoryId", x[0] ?? null)} placeholder="None" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="t-tags">Tags</Label>
              <MultiSelect id="t-tags" options={tagOptions} value={v.tagIds} onChange={(x) => set("tagIds", x)} placeholder="None" emptyText="No tags yet. Add them in Settings." />
            </div>
            {ws.groups.length > 0 && ws.perms["customize.group_task"] === true && (
              <div className="space-y-1.5">
                <Label htmlFor="t-group">Group</Label>
                <NativeSelect id="t-group" value={v.groupId ?? ""} onChange={(e) => set("groupId", e.target.value || null)}>
                  <option value="">No group</option>
                  {ws.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
          </div>

          {!editing ? (
            <Section title="Repeat" defaultOpen={!!v.repeat} badge={v.repeat ? "on" : undefined}>
              <RepeatEditor rule={v.repeat} endDate={v.endDate} startDate={v.dueDate} onChange={(r, end) => setV((p) => ({ ...p, repeat: r, endDate: end }))} />
            </Section>
          ) : (
            mode.repeating && (
              <label className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                <Checkbox checked={applyToSeries} onCheckedChange={(c) => setApplyToSeries(c === true)} />
                Also apply these changes to future repeats
              </label>
            )
          )}

          <Section title="Reminders" defaultOpen={v.reminders.length > 0} badge={v.reminders.length ? String(v.reminders.length) : undefined}>
            <RemindersEditor value={v.reminders} onChange={(r) => set("reminders", r)} />
          </Section>

          {!editing && (
            <Section title="Checklist" defaultOpen={v.checklist.length > 0} badge={v.checklist.length ? String(v.checklist.length) : undefined}>
              <ul className="space-y-1.5">
                {v.checklist.map((item, i) => (
                  <li key={i} className="flex items-center gap-2">
                    <ListChecks className="size-4 text-muted-foreground" />
                    <Input
                      aria-label={`Checklist item ${i + 1}`}
                      value={item}
                      onChange={(e) => set("checklist", v.checklist.map((x, j) => (j === i ? e.target.value : x)))}
                    />
                    <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove item" onClick={() => set("checklist", v.checklist.filter((_, j) => j !== i))}>
                      <Trash2 />
                    </Button>
                  </li>
                ))}
                <li className="flex items-center gap-2">
                  <Plus className="size-4 text-muted-foreground" />
                  <Input
                    aria-label="New checklist item"
                    placeholder="Add an item and press Enter"
                    value={newItem}
                    onChange={(e) => setNewItem(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (newItem.trim()) {
                          set("checklist", [...v.checklist, newItem.trim()]);
                          setNewItem("");
                        }
                      }
                    }}
                  />
                </li>
              </ul>
            </Section>
          )}

          {!editing && (
            <Section title="Attachments" defaultOpen={v.attachments.length > 0} badge={v.attachments.length ? String(v.attachments.length) : undefined}>
              <AttachmentsEditor value={v.attachments} onChange={(a) => set("attachments", a)} />
            </Section>
          )}
        </form>
        <DialogFooter className="items-center gap-3 sm:justify-between">
          {!editing ? (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={assignMore} onCheckedChange={(c) => setAssignMore(c === true)} />
              Assign another after this
            </label>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form="task-form" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              {editing ? "Save changes" : "Assign task"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

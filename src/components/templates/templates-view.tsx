"use client";

import { ChevronDown, FileStack, ListChecks, Loader2, MoreHorizontal, Pencil, Plus, Repeat, Trash2 } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { createTemplateAction, deleteTemplateAction, updateTemplateAction } from "@/app/(app)/tasks/templates/actions";
import { SearchBox } from "@/components/groups/search-box";
import { MultiSelect, type Option } from "@/components/multi-select";
import { NativeSelect } from "@/components/native-select";
import { RepeatEditor } from "@/components/tasks/repeat-editor";
import { CategoryDot, PriorityLabel } from "@/components/tasks/status";
import { useTaskDialog } from "@/components/tasks/task-dialog-context";
import { useQueryParams } from "@/components/tasks/use-query-params";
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
import { Textarea } from "@/components/ui/textarea";
import { UserAvatar } from "@/components/user-avatar";
import { useWorkspace } from "@/components/workspace-context";
import { describeRule } from "@/lib/recurrence";
import { fmtDate } from "@/lib/time";
import { PRIORITIES, PRIORITY_LABEL, type Priority, type RepeatRule } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { TemplateRow } from "@/server/templates";

type Perms = { create: boolean; edit: boolean; remove: boolean; use: boolean };

export function TemplatesView({
  rows,
  creators,
  q,
  createdBy,
  categoryId,
  perms,
}: {
  rows: TemplateRow[];
  creators: { id: string; name: string }[];
  q: string;
  createdBy: string;
  categoryId: string;
  perms: Perms;
}) {
  const ws = useWorkspace();
  const { openCreate } = useTaskDialog();
  const { set, pending: navigating } = useQueryParams();
  const [editing, setEditing] = useState<{ open: boolean; template: TemplateRow | null }>({ open: false, template: null });
  const [deleting, setDeleting] = useState<TemplateRow | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, start] = useTransition();

  const catIds = useMemo(() => new Set(ws.categories.map((c) => c.id)), [ws.categories]);
  const use = (t: TemplateRow) =>
    openCreate({
      title: t.title,
      description: t.description ?? "",
      priority: t.priority,
      categoryId: t.categoryId && catIds.has(t.categoryId) ? t.categoryId : null,
      checklist: t.checklist,
      repeat: t.repeat ?? null,
    });

  const filtered = q || createdBy || categoryId;

  return (
    <div className="space-y-4 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Task templates</h1>
          <p className="text-sm text-muted-foreground">Reusable outlines for the tasks your team assigns again and again</p>
        </div>
        {perms.create && (
          <Button size="sm" onClick={() => setEditing({ open: true, template: null })}>
            <Plus /> New template
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={q} onCommit={(t) => set({ q: t || null })} placeholder="Search templates" label="Search templates" />
        <NativeSelect aria-label="Created by" className="w-[calc(50%-0.25rem)] sm:w-44" value={createdBy} onChange={(e) => set({ by: e.target.value || null })}>
          <option value="">Created by anyone</option>
          {creators.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Category" className="w-[calc(50%-0.25rem)] sm:w-44" value={categoryId} onChange={(e) => set({ cat: e.target.value || null })}>
          <option value="">All categories</option>
          {ws.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
        {navigating && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
      </div>

      {rows.length === 0 ? (
        <div className="grid place-items-center rounded-lg border border-dashed py-16 text-center">
          <FileStack className="size-8 text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">
            {filtered
              ? "No templates match these filters."
              : perms.create
                ? "No templates yet. Save the tasks you assign often as templates."
                : "Your team hasn't saved any templates yet."}
          </p>
        </div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {rows.map((t) => (
            <li key={t.id} className="flex flex-col rounded-lg border bg-card p-4">
              <div className="flex items-start gap-2">
                <h2 className="min-w-0 flex-1 text-sm font-semibold break-words">{t.title}</h2>
                {(perms.edit || perms.remove) && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" className="-mt-1 -mr-1" aria-label={`Options for ${t.title}`}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {perms.edit && (
                        <DropdownMenuItem onSelect={() => setEditing({ open: true, template: t })}>
                          <Pencil /> Edit
                        </DropdownMenuItem>
                      )}
                      {perms.edit && perms.remove && <DropdownMenuSeparator />}
                      {perms.remove && (
                        <DropdownMenuItem variant="destructive" onSelect={() => (setDeleting(t), setDeleteOpen(true))}>
                          <Trash2 /> Delete
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <PriorityLabel priority={t.priority} />
                <CategoryDot name={t.categoryName} color={t.categoryColor} />
                {t.checklist.length > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <ListChecks className="size-3" />
                    {t.checklist.length} {t.checklist.length === 1 ? "item" : "items"}
                  </span>
                )}
                {t.repeat && (
                  <span className="inline-flex items-center gap-1">
                    <Repeat className="size-3" />
                    {describeRule(t.repeat)}
                  </span>
                )}
              </div>
              {t.description && <p className="mt-2 line-clamp-2 text-sm whitespace-pre-line text-muted-foreground">{t.description}</p>}
              <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  <UserAvatar name={t.createdByName || "Former member"} src={t.createdByAvatar} className="size-5" />
                  <span className="truncate">
                    {t.createdByName || "Former member"} · {fmtDate(t.createdAt, ws.workspace.timezone)}
                  </span>
                </span>
                {perms.use && (
                  <Button size="sm" variant="outline" onClick={() => use(t)}>
                    Use
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={editing.open} onOpenChange={(o) => setEditing((e) => ({ ...e, open: o }))}>
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
          <TemplateForm key={editing.template?.id ?? "new"} template={editing.template} onClose={() => setEditing((e) => ({ ...e, open: false }))} />
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting?.title}”?</AlertDialogTitle>
            <AlertDialogDescription>Tasks already created from it are not affected.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={() =>
                deleting &&
                start(async () => {
                  const res = await deleteTemplateAction(deleting.id);
                  if (!res.ok) return void toast.error(res.error);
                  toast.success("Template deleted");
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

function todayIn(tz: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** The add / edit form. It mounts each time the dialog opens, so it starts from the template's current values. */
function TemplateForm({ template, onClose }: { template: TemplateRow | null; onClose: () => void }) {
  const ws = useWorkspace();
  const [title, setTitle] = useState(template?.title ?? "");
  const [description, setDescription] = useState(template?.description ?? "");
  const [priority, setPriority] = useState<Priority>(template?.priority ?? "high");
  const [categoryId, setCategoryId] = useState<string | null>(
    template?.categoryId && ws.categories.some((c) => c.id === template.categoryId) ? template.categoryId : null,
  );
  const [checklist, setChecklist] = useState<string[]>(template?.checklist ?? []);
  const [newItem, setNewItem] = useState("");
  const [repeat, setRepeat] = useState<RepeatRule | null>(template?.repeat ?? null);
  const [repeatOpen, setRepeatOpen] = useState(!!template?.repeat);
  const [pending, start] = useTransition();

  const catOptions: Option[] = ws.categories.map((c) => ({ value: c.id, label: c.name, color: c.color }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const items = newItem.trim() ? [...checklist, newItem.trim()] : checklist;
    const input = { title, description: description || null, priority, categoryId, checklist: items.filter((s) => s.trim()), repeat };
    start(async () => {
      const res = template ? await updateTemplateAction(template.id, input) : await createTemplateAction(input);
      if (!res.ok) return void toast.error(res.error);
      toast.success(template ? "Template saved" : "Template created");
      onClose();
    });
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{template ? "Edit template" : "New template"}</DialogTitle>
        <DialogDescription>People and dates are picked when the template is used.</DialogDescription>
      </DialogHeader>
      <form id="template-form" onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="tp-title">Title *</Label>
          <Input id="tp-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} required autoFocus />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="tp-desc">Description</Label>
          <Textarea id="tp-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={10_000} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label id="tp-priority">Priority</Label>
            <div role="radiogroup" aria-labelledby="tp-priority" className="grid grid-cols-3 gap-1 rounded-md border p-0.5">
              {PRIORITIES.map((p) => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={priority === p}
                  onClick={() => setPriority(p)}
                  className={cn(
                    "h-8 rounded text-sm transition-colors",
                    priority === p ? "bg-primary font-medium text-primary-foreground" : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  {PRIORITY_LABEL[p]}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tp-cat">Category</Label>
            <MultiSelect
              id="tp-cat"
              single
              options={catOptions}
              value={categoryId ? [categoryId] : []}
              onChange={(x) => setCategoryId(x[0] ?? null)}
              placeholder="None"
              emptyText="No categories yet."
            />
          </div>
        </div>

        <div className="rounded-lg border">
          <div className="flex items-center gap-2 px-3 py-2 text-sm font-medium">
            Checklist
            {checklist.length > 0 && (
              <span className="rounded bg-secondary px-1.5 py-0.5 text-[0.7rem] font-normal text-muted-foreground">{checklist.length}</span>
            )}
          </div>
          <ul className="space-y-1.5 border-t px-3 py-3">
            {checklist.map((item, i) => (
              <li key={i} className="flex items-center gap-2">
                <ListChecks className="size-4 shrink-0 text-muted-foreground" />
                <Input
                  aria-label={`Checklist item ${i + 1}`}
                  value={item}
                  maxLength={500}
                  onChange={(e) => setChecklist(checklist.map((x, j) => (j === i ? e.target.value : x)))}
                />
                <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove item" onClick={() => setChecklist(checklist.filter((_, j) => j !== i))}>
                  <Trash2 />
                </Button>
              </li>
            ))}
            <li className="flex items-center gap-2">
              <Plus className="size-4 shrink-0 text-muted-foreground" />
              <Input
                aria-label="New checklist item"
                placeholder="Add an item and press Enter"
                value={newItem}
                maxLength={500}
                onChange={(e) => setNewItem(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (newItem.trim()) {
                      setChecklist([...checklist, newItem.trim()]);
                      setNewItem("");
                    }
                  }
                }}
              />
            </li>
          </ul>
        </div>

        <div className="rounded-lg border">
          <button
            type="button"
            onClick={() => setRepeatOpen(!repeatOpen)}
            aria-expanded={repeatOpen}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium"
          >
            Repeat
            {repeat && <span className="rounded bg-secondary px-1.5 py-0.5 text-[0.7rem] font-normal text-muted-foreground">on</span>}
            <ChevronDown className={cn("ml-auto size-4 transition-transform", repeatOpen && "rotate-180")} />
          </button>
          {repeatOpen && (
            // a template has no dates: the start and end dates are picked when it is used
            <div className="border-t px-3 py-3 [&_div:has(>#repeat-end)]:hidden">
              <RepeatEditor rule={repeat} endDate={null} startDate={todayIn(ws.workspace.timezone)} onChange={(r) => setRepeat(r)} />
            </div>
          )}
        </div>
      </form>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" form="template-form" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          {template ? "Save changes" : "Create template"}
        </Button>
      </DialogFooter>
    </>
  );
}

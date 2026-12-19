"use client";

import { Download, Lightbulb, Loader2, MoreHorizontal, Pencil, Plus, Share2, Trash2 } from "lucide-react";
import Papa from "papaparse";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { createIdeaAction, deleteIdeaAction, updateIdeaAction } from "@/app/(app)/ideas/actions";
import { SearchBox } from "@/components/groups/search-box";
import { MultiSelect, type Option } from "@/components/multi-select";
import { NativeSelect } from "@/components/native-select";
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
import { useMemberMap, useWorkspace } from "@/components/workspace-context";
import { fmtDate, fmtDateTime } from "@/lib/time";
import { ROLE_LABEL } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { IdeaRow, IdeaSort, IdeaTab } from "@/server/ideas";

const SORT_LABEL: Record<IdeaSort, string> = { newest: "Newest first", oldest: "Oldest first", title: "Title A–Z" };
const TAB_LABEL: Record<IdeaTab, string> = { mine: "My ideas", shared: "Shared with me" };

/** Stop spreadsheet apps from running a cell as a formula. */
function csvSafe(v: string | null | undefined): string {
  const s = v ?? "";
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

export function IdeasView({
  rows,
  counts,
  categories,
  tab,
  sort,
  q,
  category,
}: {
  rows: IdeaRow[];
  counts: { mine: number; shared: number };
  categories: string[];
  tab: IdeaTab;
  sort: IdeaSort;
  q: string;
  category: string;
}) {
  const { workspace, me } = useWorkspace();
  const memberMap = useMemberMap();
  const { set, pending: navigating } = useQueryParams();
  const [editing, setEditing] = useState<{ open: boolean; idea: IdeaRow | null; focusShare?: boolean }>({ open: false, idea: null });
  const [deleting, setDeleting] = useState<IdeaRow | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, start] = useTransition();

  const nameOf = (id: string) => memberMap.get(id)?.name ?? "Former member";

  const exportCsv = () => {
    const data = rows.map((r) => ({
      Title: csvSafe(r.title),
      Description: csvSafe(r.description),
      Category: csvSafe(r.category),
      Author: csvSafe(r.ownerName),
      "Shared with": csvSafe(r.sharedWith.map(nameOf).join(", ")),
      Created: fmtDateTime(r.createdAt, workspace.timezone),
      Updated: fmtDateTime(r.updatedAt, workspace.timezone),
    }));
    const csv = Papa.unparse(data, { columns: ["Title", "Description", "Category", "Author", "Shared with", "Created", "Updated"] });
    const blob = new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `ideas-${tab === "mine" ? "mine" : "shared"}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const filtered = q || category;

  return (
    <div className="space-y-4 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Idea Board</h1>
          <p className="text-sm text-muted-foreground">Jot ideas down and share the good ones with colleagues</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={rows.length === 0}>
            <Download /> Export CSV
          </Button>
          <Button size="sm" onClick={() => setEditing({ open: true, idea: null })}>
            <Plus /> New idea
          </Button>
        </div>
      </div>

      <div role="tablist" aria-label="Ideas" className="flex gap-1 overflow-x-auto border-b">
        {(["mine", "shared"] as const).map((t) => {
          const active = tab === t;
          return (
            <button
              key={t}
              role="tab"
              aria-selected={active}
              onClick={() => set({ tab: t === "mine" ? null : t, cat: null })}
              className={cn(
                "-mb-px flex items-center gap-2 border-b-2 px-3 py-2 text-sm whitespace-nowrap transition-colors",
                active ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {TAB_LABEL[t]}
              <span className={cn("rounded-full px-1.5 text-xs", active ? "bg-primary text-primary-foreground" : "bg-muted")}>{counts[t]}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={q} onCommit={(t) => set({ q: t || null })} placeholder="Search ideas" label="Search ideas" />
        <NativeSelect aria-label="Category" className="w-[calc(50%-0.25rem)] sm:w-44" value={category} onChange={(e) => set({ cat: e.target.value || null })}>
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Sort" className="w-[calc(50%-0.25rem)] sm:w-40" value={sort} onChange={(e) => set({ sort: e.target.value === "newest" ? null : e.target.value })}>
          {(Object.keys(SORT_LABEL) as IdeaSort[]).map((s) => (
            <option key={s} value={s}>
              {SORT_LABEL[s]}
            </option>
          ))}
        </NativeSelect>
        {navigating && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
      </div>

      {rows.length === 0 ? (
        <div className="grid place-items-center rounded-lg border border-dashed py-16 text-center">
          <Lightbulb className="size-8 text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">
            {filtered
              ? "No ideas match your search."
              : tab === "mine"
                ? "No ideas yet. Write down your first one."
                : "Nobody has shared an idea with you yet."}
          </p>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => (
            <IdeaCard
              key={r.id}
              idea={r}
              mine={r.createdBy === me.id}
              nameOf={nameOf}
              tz={workspace.timezone}
              onEdit={() => setEditing({ open: true, idea: r })}
              onShare={() => setEditing({ open: true, idea: r, focusShare: true })}
              onDelete={() => (setDeleting(r), setDeleteOpen(true))}
            />
          ))}
        </ul>
      )}

      <Dialog open={editing.open} onOpenChange={(o) => setEditing((e) => ({ ...e, open: o }))}>
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
          <IdeaForm
            key={`${editing.idea?.id ?? "new"}-${editing.focusShare ? "share" : "edit"}`}
            idea={editing.idea}
            focusShare={editing.focusShare}
            categories={categories}
            onClose={() => setEditing((e) => ({ ...e, open: false }))}
          />
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting?.title}”?</AlertDialogTitle>
            <AlertDialogDescription>It is removed for you and for everyone you shared it with.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={() =>
                deleting &&
                start(async () => {
                  const res = await deleteIdeaAction(deleting.id);
                  if (!res.ok) return void toast.error(res.error);
                  toast.success("Idea deleted");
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

function IdeaCard({
  idea,
  mine,
  nameOf,
  tz,
  onEdit,
  onShare,
  onDelete,
}: {
  idea: IdeaRow;
  mine: boolean;
  nameOf: (id: string) => string;
  tz: string;
  onEdit: () => void;
  onShare: () => void;
  onDelete: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const long = (idea.description?.length ?? 0) > 220 || (idea.description?.split("\n").length ?? 0) > 4;
  return (
    <li className="flex flex-col rounded-lg border bg-card p-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <span className="inline-flex max-w-full items-center rounded-full bg-primary/10 px-2 py-0.5 text-[0.7rem] font-medium text-primary">
            <span className="truncate">{idea.category}</span>
          </span>
          <h3 className="mt-1.5 text-sm font-semibold break-words">{idea.title}</h3>
        </div>
        {mine && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" className="-mt-1 -mr-1" aria-label={`Options for ${idea.title}`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onEdit}>
                <Pencil /> Edit
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onShare}>
                <Share2 /> Share
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                <Trash2 /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {idea.description && (
        <div className="mt-1.5">
          <p className={cn("text-sm whitespace-pre-line text-muted-foreground", !expanded && "line-clamp-4")}>{idea.description}</p>
          {long && (
            <button onClick={() => setExpanded(!expanded)} className="mt-1 text-xs font-medium text-primary hover:underline">
              {expanded ? "Show less" : "Show more"}
            </button>
          )}
        </div>
      )}
      <div className="mt-auto flex items-center justify-between gap-2 pt-3 text-xs text-muted-foreground">
        {mine ? (
          idea.sharedWith.length ? (
            <span className="flex min-w-0 items-center gap-1.5" title={idea.sharedWith.map(nameOf).join(", ")}>
              <span className="flex -space-x-1.5">
                {idea.sharedWith.slice(0, 4).map((id) => (
                  <UserAvatar key={id} name={nameOf(id)} className="size-5 ring-2 ring-card" />
                ))}
              </span>
              <span className="truncate">Shared with {idea.sharedWith.length}</span>
            </span>
          ) : (
            <span>Only you</span>
          )
        ) : (
          <span className="flex min-w-0 items-center gap-1.5">
            <UserAvatar name={idea.ownerName} src={idea.ownerAvatar} className="size-5" />
            <span className="truncate">{idea.ownerName}</span>
          </span>
        )}
        <span className="shrink-0" title={fmtDateTime(idea.createdAt, tz)}>
          {fmtDate(idea.createdAt, tz)}
        </span>
      </div>
    </li>
  );
}

/** The add / edit / share form. It mounts each time the dialog opens, so it starts from the idea's current values. */
function IdeaForm({
  idea,
  focusShare,
  categories,
  onClose,
}: {
  idea: IdeaRow | null;
  focusShare?: boolean;
  categories: string[];
  onClose: () => void;
}) {
  const ws = useWorkspace();
  const [title, setTitle] = useState(idea?.title ?? "");
  const [description, setDescription] = useState(idea?.description ?? "");
  const [category, setCategory] = useState(idea?.category ?? "General");
  const [shareWith, setShareWith] = useState<string[]>(idea?.sharedWith ?? []);
  const [pending, start] = useTransition();

  const options: Option[] = useMemo(
    () => ws.members.filter((m) => m.id !== ws.me.id).map((m) => ({ value: m.id, label: m.name, hint: ROLE_LABEL[m.role] })),
    [ws.members, ws.me.id],
  );

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const input = { title, description: description || null, category: category.trim() || "General", shareWith };
    start(async () => {
      const res = idea ? await updateIdeaAction(idea.id, input) : await createIdeaAction(input);
      if (!res.ok) return void toast.error(res.error);
      toast.success(idea ? "Idea saved" : "Idea added");
      onClose();
    });
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{idea ? (focusShare ? "Share idea" : "Edit idea") : "New idea"}</DialogTitle>
        <DialogDescription>Only you can change it. People you share it with can read it.</DialogDescription>
      </DialogHeader>
      <form id="idea-form" onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="i-title">Title *</Label>
          <Input id="i-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required autoFocus={!focusShare} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="i-desc">Details</Label>
          <Textarea id="i-desc" rows={5} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={5000} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="i-cat">Category</Label>
          <Input id="i-cat" list="idea-categories" value={category} onChange={(e) => setCategory(e.target.value)} maxLength={60} placeholder="General" />
          <datalist id="idea-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="i-share">Share with</Label>
          <MultiSelect id="i-share" options={options} value={shareWith} onChange={setShareWith} placeholder="Only me" />
        </div>
      </form>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" form="idea-form" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          {idea ? "Save" : "Add idea"}
        </Button>
      </DialogFooter>
    </>
  );
}

"use client";

import { ArrowDown, ArrowUp, Loader2, Palette, Pencil, Plus, Tag, Trash2 } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  createCategoryAction,
  deleteCategoryAction,
  moveCategoryAction,
  updateCategoryAction,
} from "@/app/(app)/settings/categories/actions";
import { createTagAction, deleteTagAction, updateTagAction } from "@/app/(app)/settings/tags/actions";
import { NativeSelect } from "@/components/native-select";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ActionResult } from "@/lib/action";
import { ColorPicker, SWATCHES } from "./color-picker";
import { SectionHeader } from "./section-header";

type Item = { id: string; name: string; color: string; parentId: string | null; uses: number };
type Kind = "category" | "tag";
type Values = { name: string; color: string; parentId: string };

const COPY: Record<Kind, { title: string; blurb: string; noun: string; max: number; empty: string }> = {
  category: {
    title: "Categories",
    blurb: "Group tasks by area of work. The order here is the order in task forms and filters.",
    noun: "category",
    max: 60,
    empty: "No categories yet. Add the first one above.",
  },
  tag: {
    title: "Tags",
    blurb: "Short labels you can put on any task, several at a time.",
    noun: "tag",
    max: 40,
    empty: "No tags yet. Add the first one above.",
  },
};

/** Every category under `id`, at any depth (so it can't become its own ancestor). */
function descendants(items: Item[], id: string): Set<string> {
  const out = new Set<string>();
  const walk = (p: string) =>
    items.forEach((c) => {
      if (c.parentId === p && !out.has(c.id)) {
        out.add(c.id);
        walk(c.id);
      }
    });
  walk(id);
  return out;
}

function TagChip({ name, color }: { name: string; color: string }) {
  return (
    <span className="max-w-full truncate rounded px-1.5 py-0.5 text-xs font-medium" style={{ backgroundColor: `${color}22`, color }}>
      {name || "Preview"}
    </span>
  );
}

function Fields({
  kind,
  idPrefix,
  values,
  onChange,
  parents,
}: {
  kind: Kind;
  idPrefix: string;
  values: Values;
  onChange: (v: Values) => void;
  parents: Item[];
}) {
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-name`}>Name *</Label>
        <Input
          id={`${idPrefix}-name`}
          value={values.name}
          maxLength={COPY[kind].max}
          onChange={(e) => onChange({ ...values, name: e.target.value })}
          placeholder={kind === "category" ? "e.g. Accounts" : "e.g. Urgent"}
          autoComplete="off"
        />
      </div>
      <div className="space-y-1.5">
        <Label>Colour</Label>
        <ColorPicker value={values.color} onChange={(color) => onChange({ ...values, color })} />
      </div>
      {kind === "category" && (
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-parent`}>Parent category</Label>
          <NativeSelect id={`${idPrefix}-parent`} value={values.parentId} onChange={(e) => onChange({ ...values, parentId: e.target.value })}>
            <option value="">None (top level)</option>
            {parents.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
    </>
  );
}

export function ListManager({ kind, items }: { kind: Kind; items: Item[] }) {
  const copy = COPY[kind];
  const isCat = kind === "category";
  const blank: Values = { name: "", color: SWATCHES[isCat ? 0 : 2], parentId: "" };
  const [draft, setDraft] = useState<Values>(blank);
  const [editing, setEditing] = useState<{ item: Item; values: Values } | null>(null);
  const [deleting, setDeleting] = useState<Item | null>(null);
  const [busy, start] = useTransition();
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const act = (fn: () => Promise<ActionResult<unknown>>, ok: string, after?: () => void) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) return void toast.error(res.error);
      toast.success(ok);
      after?.();
    });

  const payload = (v: Values) => ({ name: v.name, color: v.color, ...(isCat ? { parentId: v.parentId || null } : {}) });

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim()) return void toast.error("Enter a name.");
    act(
      () => (isCat ? createCategoryAction(payload(draft)) : createTagAction(payload(draft))),
      `Added “${draft.name.trim()}”`,
      () => setDraft({ ...blank, color: draft.color }),
    );
  };

  const saveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const { item, values } = editing;
    act(
      () => (isCat ? updateCategoryAction(item.id, payload(values)) : updateTagAction(item.id, payload(values))),
      "Saved",
      () => setEditing(null),
    );
  };

  const editParents = editing ? (() => {
    const banned = descendants(items, editing.item.id);
    return items.filter((c) => c.id !== editing.item.id && !banned.has(c.id));
  })() : [];

  const Icon = isCat ? Palette : Tag;

  return (
    <div className="max-w-3xl space-y-4">
      <SectionHeader title={copy.title} description={copy.blurb} />

      <form onSubmit={add} className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
        <h3 className="mb-3 text-sm font-medium">Add a {copy.noun}</h3>
        <div className={isCat ? "grid gap-4 sm:grid-cols-[1fr_1fr]" : "grid gap-4 sm:grid-cols-[1fr_auto]"}>
          <Fields kind={kind} idPrefix="new" values={draft} onChange={setDraft} parents={items} />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Plus />}
            Add {copy.noun}
          </Button>
          {!isCat && <TagChip name={draft.name.trim()} color={draft.color} />}
        </div>
      </form>

      {items.length === 0 ? (
        <div className="grid place-items-center rounded-lg border border-dashed py-12 text-center">
          <Icon className="size-8 text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">{copy.empty}</p>
        </div>
      ) : (
        <ul className="divide-y rounded-xl bg-card ring-1 ring-foreground/10" aria-label={copy.title}>
          {items.map((it, i) => {
            const parent = it.parentId ? byId.get(it.parentId) : null;
            return (
              <li key={it.id} className="flex items-center gap-2 px-3 py-2">
                {isCat && (
                  <div className="flex shrink-0">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Move ${it.name} up`}
                      disabled={busy || i === 0}
                      onClick={() => act(() => moveCategoryAction(it.id, "up"), "Order updated")}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Move ${it.name} down`}
                      disabled={busy || i === items.length - 1}
                      onClick={() => act(() => moveCategoryAction(it.id, "down"), "Order updated")}
                    >
                      <ArrowDown />
                    </Button>
                  </div>
                )}
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  {isCat ? (
                    <>
                      <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: it.color }} aria-hidden />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{it.name}</div>
                        {parent && <div className="truncate text-xs text-muted-foreground">Under {parent.name}</div>}
                      </div>
                    </>
                  ) : (
                    <TagChip name={it.name} color={it.color} />
                  )}
                </div>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {it.uses} {it.uses === 1 ? "task" : "tasks"}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Edit ${it.name}`}
                  onClick={() => setEditing({ item: it, values: { name: it.name, color: it.color, parentId: it.parentId ?? "" } })}
                >
                  <Pencil />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={`Delete ${it.name}`} onClick={() => setDeleting(it)}>
                  <Trash2 />
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit {copy.noun}</DialogTitle>
            <DialogDescription>Tasks already using it show the new name and colour.</DialogDescription>
          </DialogHeader>
          {editing && (
            <form id="edit-list-item" onSubmit={saveEdit} className="space-y-4">
              <Fields kind={kind} idPrefix="edit" values={editing.values} onChange={(values) => setEditing({ ...editing, values })} parents={editParents} />
              {!isCat && <TagChip name={editing.values.name.trim()} color={editing.values.color} />}
            </form>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="submit" form="edit-list-item" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting && deleting.uses > 0
                ? `${deleting.uses} ${deleting.uses === 1 ? "task keeps" : "tasks keep"} showing it, but it won't be offered for new tasks.`
                : `It won't be offered for new tasks any more.`}
              {isCat && deleting && items.some((c) => c.parentId === deleting.id) && " Its sub-categories move to the top level."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const d = deleting!;
                act(() => (isCat ? deleteCategoryAction(d.id) : deleteTagAction(d.id)), `Deleted “${d.name}”`);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

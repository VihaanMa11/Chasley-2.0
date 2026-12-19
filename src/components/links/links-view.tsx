"use client";

import { ExternalLink, Link2, Loader2, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { createLinkAction, deleteLinkAction, updateLinkAction } from "@/app/(app)/links/actions";
import { SearchBox } from "@/components/groups/search-box";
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
import { cn } from "@/lib/utils";
import type { LinkRow } from "@/server/links";

type Perms = { add: boolean; edit: boolean; remove: boolean };

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function LinksView({
  rows,
  categories,
  q,
  category,
  perms,
}: {
  rows: LinkRow[];
  categories: { name: string; count: number }[];
  q: string;
  category: string;
  perms: Perms;
}) {
  const { set, pending: navigating } = useQueryParams();
  const [editing, setEditing] = useState<{ open: boolean; link: LinkRow | null }>({ open: false, link: null });
  const [deleting, setDeleting] = useState<LinkRow | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, start] = useTransition();

  const total = categories.reduce((n, c) => n + c.count, 0);
  const sections = useMemo(() => {
    const m = new Map<string, LinkRow[]>();
    for (const r of rows) m.set(r.category, [...(m.get(r.category) ?? []), r]);
    return [...m.entries()];
  }, [rows]);

  return (
    <div className="space-y-4 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Links</h1>
          <p className="text-sm text-muted-foreground">Handy company links, all in one place</p>
        </div>
        {perms.add && (
          <Button size="sm" onClick={() => setEditing({ open: true, link: null })}>
            <Plus /> Add link
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={q} onCommit={(t) => set({ q: t || null })} placeholder="Search title, address or description" label="Search links" className="sm:w-72" />
        {navigating && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
      </div>

      {categories.length > 0 && (
        <div role="group" aria-label="Category" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {[{ name: "", count: total }, ...categories].map((c) => {
            const active = category === c.name;
            return (
              <button
                key={c.name || "__all"}
                aria-pressed={active}
                onClick={() => set({ cat: c.name || null })}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs whitespace-nowrap transition-colors",
                  active ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted",
                )}
              >
                {c.name || "All"}
                <span className={cn("rounded-full px-1.5 text-[0.65rem]", active ? "bg-primary-foreground/20" : "bg-muted")}>{c.count}</span>
              </button>
            );
          })}
        </div>
      )}

      {rows.length === 0 ? (
        <div className="grid place-items-center rounded-lg border border-dashed py-16 text-center">
          <Link2 className="size-8 text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">
            {total === 0
              ? perms.add
                ? "No links yet. Add the tools and pages your team uses most."
                : "No links have been added yet."
              : "No links match your search."}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {sections.map(([cat, items]) => (
            <section key={cat} aria-label={cat}>
              {!category && (
                <h2 className="mb-2 text-xs font-medium tracking-wider text-muted-foreground uppercase">
                  {cat} <span className="font-normal">· {items.length}</span>
                </h2>
              )}
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {items.map((l) => (
                  <li key={l.id} className="group relative flex gap-3 rounded-lg border bg-card p-3 transition-colors hover:border-primary/40">
                    <span className="grid size-9 shrink-0 place-items-center rounded-md bg-primary/10 text-sm font-semibold text-primary uppercase">
                      {hostOf(l.url).slice(0, 1)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <a
                        href={l.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 text-sm font-medium after:absolute after:inset-0 hover:underline"
                      >
                        <span className="truncate">{l.title}</span>
                        <ExternalLink className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                      </a>
                      <div className="truncate text-xs text-muted-foreground">{hostOf(l.url)}</div>
                      {l.description && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{l.description}</p>}
                    </div>
                    {(perms.edit || perms.remove) && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" className="relative z-10 -mt-1 -mr-1" aria-label={`Options for ${l.title}`}>
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {perms.edit && (
                            <DropdownMenuItem onSelect={() => setEditing({ open: true, link: l })}>
                              <Pencil /> Edit
                            </DropdownMenuItem>
                          )}
                          {perms.edit && perms.remove && <DropdownMenuSeparator />}
                          {perms.remove && (
                            <DropdownMenuItem variant="destructive" onSelect={() => (setDeleting(l), setDeleteOpen(true))}>
                              <Trash2 /> Delete
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <Dialog open={editing.open} onOpenChange={(o) => setEditing((e) => ({ ...e, open: o }))}>
        <DialogContent className="sm:max-w-md">
          <LinkForm
            key={editing.link?.id ?? "new"}
            link={editing.link}
            categories={categories.map((c) => c.name)}
            defaultCategory={category}
            onClose={() => setEditing((e) => ({ ...e, open: false }))}
          />
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting?.title}”?</AlertDialogTitle>
            <AlertDialogDescription>It is removed from the list for everyone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={() =>
                deleting &&
                start(async () => {
                  const res = await deleteLinkAction(deleting.id);
                  if (!res.ok) return void toast.error(res.error);
                  toast.success("Link deleted");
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

/** The add / edit form. It mounts each time the dialog opens, so it starts from the link's current values. */
function LinkForm({
  link,
  categories,
  defaultCategory,
  onClose,
}: {
  link: LinkRow | null;
  categories: string[];
  defaultCategory: string;
  onClose: () => void;
}) {
  const [category, setCategory] = useState(link?.category ?? (defaultCategory || "General"));
  const [title, setTitle] = useState(link?.title ?? "");
  const [url, setUrl] = useState(link?.url ?? "");
  const [description, setDescription] = useState(link?.description ?? "");
  const [pending, start] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = url.trim();
    // "example.com" → "https://example.com"; other schemes are refused by the server
    const full = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
    const input = { category: category.trim() || "General", title, url: full, description: description || null };
    start(async () => {
      const res = link ? await updateLinkAction(link.id, input) : await createLinkAction(input);
      if (!res.ok) return void toast.error(res.error);
      toast.success(link ? "Link saved" : "Link added");
      onClose();
    });
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{link ? "Edit link" : "Add a link"}</DialogTitle>
        <DialogDescription>Links open in a new tab.</DialogDescription>
      </DialogHeader>
      <form id="link-form" onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="l-title">Title *</Label>
          <Input id="l-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required autoFocus />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="l-url">Web address *</Label>
          <Input id="l-url" type="text" inputMode="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={2000} required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="l-cat">Category</Label>
          <Input id="l-cat" list="link-categories" value={category} onChange={(e) => setCategory(e.target.value)} maxLength={60} placeholder="General" />
          <datalist id="link-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="l-desc">Description</Label>
          <Textarea id="l-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} />
        </div>
      </form>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" form="link-form" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          {link ? "Save changes" : "Add link"}
        </Button>
      </DialogFooter>
    </>
  );
}

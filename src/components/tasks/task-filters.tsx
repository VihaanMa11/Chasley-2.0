"use client";

import { Bookmark, Filter, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { deleteFilterAction, saveFilterAction } from "@/app/(app)/tasks/filter-actions";
import { MultiSelect } from "@/components/multi-select";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useWorkspace } from "@/components/workspace-context";
import { activeFilterCount, type TaskQuery } from "@/lib/task-query";
import { FREQUENCIES, FREQUENCY_LABEL, PRIORITIES, PRIORITY_LABEL } from "@/lib/types";
import { useQueryParams } from "./use-query-params";

export function FiltersPopover({ query, hide = [] }: { query: TaskQuery; hide?: ("assigner" | "assignee")[] }) {
  const ws = useWorkspace();
  const { set } = useQueryParams();
  const n = activeFilterCount(query);
  const people = ws.members.map((m) => ({ value: m.id, label: m.name }));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm">
          <Filter /> Filters{n > 0 && <span className="rounded bg-primary px-1 text-[0.65rem] text-primary-foreground">{n}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 space-y-3">
        <div className="space-y-1.5">
          <Label>Category</Label>
          <MultiSelect options={ws.categories.map((c) => ({ value: c.id, label: c.name, color: c.color }))} value={query.categoryIds} onChange={(v) => set({ cat: v })} placeholder="Any" />
        </div>
        {!hide.includes("assigner") && (
          <div className="space-y-1.5">
            <Label>Assigned by</Label>
            <MultiSelect options={people} value={query.assignerIds} onChange={(v) => set({ by: v })} placeholder="Anyone" />
          </div>
        )}
        {!hide.includes("assignee") && (
          <div className="space-y-1.5">
            <Label>Assigned to</Label>
            <MultiSelect options={people} value={query.assigneeIds} onChange={(v) => set({ to_user: v })} placeholder="Anyone" />
          </div>
        )}
        <div className="space-y-1.5">
          <Label>Frequency</Label>
          <MultiSelect options={FREQUENCIES.map((f) => ({ value: f, label: FREQUENCY_LABEL[f] }))} value={query.frequencies} onChange={(v) => set({ freq: v })} placeholder="Any" />
        </div>
        <div className="space-y-1.5">
          <Label>Priority</Label>
          <MultiSelect options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))} value={query.priorities} onChange={(v) => set({ pri: v })} placeholder="Any" />
        </div>
        <div className="space-y-1.5">
          <Label>Tag</Label>
          <MultiSelect options={ws.tags.map((t) => ({ value: t.id, label: t.name, color: t.color }))} value={query.tagIds} onChange={(v) => set({ tag: v })} placeholder="Any" />
        </div>
        {n > 0 && (
          <Button variant="ghost" size="sm" className="w-full" onClick={() => set({ cat: null, by: null, to_user: null, freq: null, pri: null, tag: null })}>
            Clear filters
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function SavedFilters({ page, saved }: { page: string; saved: { id: string; name: string; query: string }[] }) {
  const { params, pathname } = useQueryParams();
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const save = async () => {
    const q = new URLSearchParams(params.toString());
    q.delete("task");
    const res = await saveFilterAction(page, name, q.toString());
    if (!res.ok) return void toast.error(res.error);
    toast.success("Filter saved");
    setName("");
    setOpen(false);
  };
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          <Bookmark /> Saved
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Saved filters</DropdownMenuLabel>
        {saved.length === 0 && <div className="px-2 py-1.5 text-xs text-muted-foreground">None yet.</div>}
        {saved.map((s) => (
          <DropdownMenuItem key={s.id} asChild>
            <div className="flex items-center justify-between">
              <a href={`${pathname}?${s.query}`} className="flex-1 truncate">
                {s.name}
              </a>
              <button
                aria-label={`Delete ${s.name}`}
                onClick={async (e) => {
                  e.preventDefault();
                  const r = await deleteFilterAction(s.id);
                  if (!r.ok) toast.error(r.error);
                }}
              >
                <Trash2 className="size-3.5 text-muted-foreground" />
              </button>
            </div>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <form
          className="flex gap-1.5 p-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) save();
          }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Save current as…" className="h-8" aria-label="Filter name" />
          <Button size="sm" type="submit" disabled={!name.trim()}>
            Save
          </Button>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

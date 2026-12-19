"use client";

import { Check, ChevronDown, Loader2, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { NativeSelect } from "@/components/native-select";
import { useQueryParams } from "@/components/tasks/use-query-params";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useWorkspace } from "@/components/workspace-context";
import { RANGE_LABEL } from "@/lib/time";
import { FREQUENCIES, FREQUENCY_LABEL } from "@/lib/types";
import { cn } from "@/lib/utils";
import { DASH_RANGES, DEFAULT_RANGE, type DashboardQuery } from "./query";

type Opt = { value: string; label: string; color?: string };

/** A compact "Category ▾" button that opens a searchable multi-select. */
function FacetFilter({ label, options, value, onChange }: { label: string; options: Opt[]; value: string[]; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const chosen = options.filter((o) => value.includes(o.value));
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className={cn("max-w-56 font-normal", chosen.length > 0 && "border-primary/50 bg-accent/50")}
          aria-label={`${label} filter${chosen.length ? `: ${chosen.map((c) => c.label).join(", ")}` : ""}`}
        >
          <span className="text-muted-foreground">{label}</span>
          {chosen.length === 1 && <span className="truncate font-medium">{chosen[0].label}</span>}
          {chosen.length > 1 && <span className="rounded bg-primary px-1 text-[0.65rem] font-medium text-primary-foreground">{chosen.length}</span>}
          <ChevronDown className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder={`Search ${label.toLowerCase()}…`} />
          <CommandList>
            <CommandEmpty>No matches.</CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem key={o.value} value={`${o.label} ${o.value}`} onSelect={() => toggle(o.value)}>
                  <Check className={cn("size-4", value.includes(o.value) ? "opacity-100" : "opacity-0")} />
                  {o.color && <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: o.color }} />}
                  <span className="truncate">{o.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
        {value.length > 0 && (
          <div className="border-t p-1">
            <Button variant="ghost" size="sm" className="w-full" onClick={() => onChange([])}>
              Clear {label.toLowerCase()}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function DashboardFilters({
  query,
  bounds,
  end,
}: {
  query: DashboardQuery;
  /** the current range as inclusive dates: pre-fills the custom range */
  bounds: { from: string | null; to: string | null };
  end?: React.ReactNode;
}) {
  const ws = useWorkspace();
  const { set, pending } = useQueryParams();
  const [q, setQ] = useState(query.q);
  // follow the URL when it changes from elsewhere (back button, Clear, a saved link)
  const [urlQ, setUrlQ] = useState(query.q);
  if (urlQ !== query.q) {
    setUrlQ(query.q);
    if (q.trim() !== query.q) setQ(query.q);
  }
  useEffect(() => {
    if (q.trim() === query.q) return;
    const t = setTimeout(() => set({ q: q.trim() }), 350);
    return () => clearTimeout(t);
  }, [q, query.q, set]);

  const anyFilter =
    query.q !== "" || query.assigneeIds.length + query.categoryIds.length + query.tagIds.length + query.frequencies.length > 0;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative w-full sm:w-60">
        <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title or T-number" className="pl-8" aria-label="Search tasks" />
      </div>
      <NativeSelect
        aria-label="Due date range"
        className="w-36"
        value={query.range}
        onChange={(e) => {
          const r = e.target.value;
          if (r === "custom") set({ range: r, from: bounds.from, to: bounds.to });
          else set({ range: r === DEFAULT_RANGE ? null : r, from: null, to: null });
        }}
      >
        {DASH_RANGES.map((r) => (
          <option key={r} value={r}>
            {RANGE_LABEL[r]}
          </option>
        ))}
      </NativeSelect>
      {query.range === "custom" && (
        <div className="flex items-center gap-1.5">
          <Input
            type="date"
            aria-label="From date"
            className="w-36"
            value={query.from ?? ""}
            max={query.to}
            onChange={(e) => set({ from: e.target.value || null })}
          />
          <span className="text-sm text-muted-foreground">to</span>
          <Input
            type="date"
            aria-label="To date"
            className="w-36"
            value={query.to ?? ""}
            min={query.from}
            onChange={(e) => set({ to: e.target.value || null })}
          />
        </div>
      )}
      <FacetFilter
        label="Assigned to"
        options={ws.members.map((m) => ({ value: m.id, label: m.name }))}
        value={query.assigneeIds}
        onChange={(v) => set({ to_user: v })}
      />
      <FacetFilter
        label="Category"
        options={ws.categories.map((c) => ({ value: c.id, label: c.name, color: c.color }))}
        value={query.categoryIds}
        onChange={(v) => set({ cat: v })}
      />
      <FacetFilter label="Tag" options={ws.tags.map((t) => ({ value: t.id, label: t.name, color: t.color }))} value={query.tagIds} onChange={(v) => set({ tag: v })} />
      <FacetFilter
        label="Frequency"
        options={FREQUENCIES.map((f) => ({ value: f, label: FREQUENCY_LABEL[f] }))}
        value={query.frequencies}
        onChange={(v) => set({ freq: v })}
      />
      {anyFilter && (
        <Button
          variant="ghost"
          onClick={() => {
            setQ("");
            set({ q: null, to_user: null, cat: null, tag: null, freq: null });
          }}
        >
          <X /> Clear
        </Button>
      )}
      {pending && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Loading" />}
      {end && <div className="ml-auto">{end}</div>}
    </div>
  );
}

"use client";

import { Check, ChevronsUpDown, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export type Option = { value: string; label: string; color?: string; hint?: string };

export function MultiSelect({
  options,
  value,
  onChange,
  placeholder = "Select…",
  single = false,
  className,
  id,
  emptyText = "No matches.",
  allowClear = true,
}: {
  options: Option[];
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  single?: boolean;
  className?: string;
  id?: string;
  emptyText?: string;
  allowClear?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.filter((o) => value.includes(o.value));
  const toggle = (v: string) => {
    if (single) {
      onChange(value[0] === v && allowClear ? [] : [v]);
      setOpen(false);
    } else onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn("h-auto min-h-9 w-full justify-between px-2.5 py-1 font-normal", className)}
        >
          <span className="flex min-w-0 flex-1 flex-wrap gap-1 text-left">
            {selected.length === 0 && <span className="text-muted-foreground">{placeholder}</span>}
            {single && selected[0] && <span className="truncate">{selected[0].label}</span>}
            {!single &&
              selected.map((o) => (
                <span key={o.value} className="inline-flex items-center gap-1 rounded bg-secondary px-1.5 py-0.5 text-xs">
                  {o.color && <span className="size-2 rounded-full" style={{ backgroundColor: o.color }} />}
                  {o.label}
                  <span
                    role="button"
                    tabIndex={-1}
                    aria-label={`Remove ${o.label}`}
                    className="text-muted-foreground hover:text-foreground"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      toggle(o.value);
                    }}
                  >
                    <X className="size-3" />
                  </span>
                </span>
              ))}
          </span>
          <ChevronsUpDown className="ml-1 size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-56 p-0" align="start">
        <Command>
          <CommandInput placeholder="Search…" />
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem key={o.value} value={`${o.label} ${o.hint ?? ""} ${o.value}`} onSelect={() => toggle(o.value)}>
                  <Check className={cn("size-4", value.includes(o.value) ? "opacity-100" : "opacity-0")} />
                  {o.color && <span className="size-2.5 rounded-full" style={{ backgroundColor: o.color }} />}
                  <span className="truncate">{o.label}</span>
                  {o.hint && <span className="ml-auto truncate text-xs text-muted-foreground">{o.hint}</span>}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

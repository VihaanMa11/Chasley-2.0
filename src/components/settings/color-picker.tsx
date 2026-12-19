"use client";

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export const SWATCHES = [
  "#0f766e",
  "#0891b2",
  "#2563eb",
  "#7c3aed",
  "#c026d3",
  "#e11d48",
  "#ea580c",
  "#ca8a04",
  "#65a30d",
  "#64748b",
];

/** Preset colour swatches plus a native picker for anything else. */
export function ColorPicker({ value, onChange, label = "Colour" }: { value: string; onChange: (v: string) => void; label?: string }) {
  const custom = !SWATCHES.includes(value.toLowerCase());
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {SWATCHES.map((c) => {
        const on = value.toLowerCase() === c;
        return (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={c}
            onClick={() => onChange(c)}
            className={cn(
              "grid size-6 place-items-center rounded-full ring-offset-2 ring-offset-background outline-none focus-visible:ring-2 focus-visible:ring-ring",
              on && "ring-2 ring-foreground/40",
            )}
            style={{ backgroundColor: c }}
          >
            {on && <Check className="size-3.5 text-white" />}
          </button>
        );
      })}
      <label
        className={cn(
          "relative grid size-6 cursor-pointer place-items-center overflow-hidden rounded-full border border-dashed border-muted-foreground/50 ring-offset-2 ring-offset-background focus-within:ring-2 focus-within:ring-ring",
          custom && "border-solid ring-2 ring-foreground/40",
        )}
        style={custom ? { backgroundColor: value } : undefined}
        title="Custom colour"
      >
        <span className="sr-only">Custom colour</span>
        {!custom && <span className="text-xs leading-none text-muted-foreground">+</span>}
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" />
      </label>
    </div>
  );
}

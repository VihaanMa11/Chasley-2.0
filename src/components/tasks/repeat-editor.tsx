"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/native-select";
import { describeRule } from "@/lib/recurrence";
import { WEEKDAY_SHORT, type RepeatRule } from "@/lib/types";
import { cn } from "@/lib/utils";

const KINDS: { value: RepeatRule["kind"] | "none"; label: string }[] = [
  { value: "none", label: "Does not repeat" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "yearly", label: "Yearly" },
  { value: "periodic", label: "Periodically (every N days)" },
  { value: "custom", label: "Custom" },
];

function defaultFor(kind: RepeatRule["kind"], startDate: string): RepeatRule {
  const d = new Date(`${startDate}T00:00:00`);
  const wd = ((d.getDay() + 6) % 7) + 1;
  switch (kind) {
    case "daily":
      return { kind };
    case "weekly":
      return { kind, weekdays: [wd] };
    case "monthly":
      return { kind, monthDates: [d.getDate() || 1] };
    case "yearly":
      return { kind, month: d.getMonth() + 1 || 1, day: d.getDate() || 1 };
    case "periodic":
      return { kind, intervalDays: 2 };
    case "custom":
      return { kind, every: "month", nthWeeks: [1], weekdays: [wd] };
  }
}

function Toggles({
  items,
  value,
  onChange,
  label,
}: {
  items: { v: number; l: string }[];
  value: number[];
  onChange: (v: number[]) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1">
      {items.map(({ v, l }) => {
        const on = value.includes(v);
        return (
          <button
            key={v}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== v) : [...value, v].sort((a, b) => a - b))}
            className={cn(
              "h-8 min-w-9 rounded-md border px-2 text-xs font-medium transition-colors",
              on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
            )}
          >
            {l}
          </button>
        );
      })}
    </div>
  );
}

const WEEKDAY_ITEMS = [1, 2, 3, 4, 5, 6, 7].map((v) => ({ v, l: WEEKDAY_SHORT[v] }));
const NTH_ITEMS = [
  { v: 1, l: "1st" },
  { v: 2, l: "2nd" },
  { v: 3, l: "3rd" },
  { v: 4, l: "4th" },
  { v: 5, l: "Last" },
];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function RepeatEditor({
  rule,
  endDate,
  startDate,
  onChange,
}: {
  rule: RepeatRule | null;
  endDate: string | null;
  startDate: string;
  onChange: (rule: RepeatRule | null, endDate: string | null) => void;
}) {
  const set = (r: RepeatRule | null) => onChange(r, r ? endDate : null);
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="repeat-kind">Repeat</Label>
          <NativeSelect
            id="repeat-kind"
            value={rule?.kind ?? "none"}
            onChange={(e) => set(e.target.value === "none" ? null : defaultFor(e.target.value as RepeatRule["kind"], startDate))}
          >
            {KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </NativeSelect>
        </div>
        {rule && (
          <div className="space-y-1.5">
            <Label htmlFor="repeat-end">End date</Label>
            <Input
              id="repeat-end"
              type="date"
              min={startDate}
              value={endDate ?? ""}
              onChange={(e) => onChange(rule, e.target.value || null)}
            />
          </div>
        )}
      </div>

      {rule?.kind === "weekly" && (
        <Toggles label="Weekdays" items={WEEKDAY_ITEMS} value={rule.weekdays} onChange={(weekdays) => set({ ...rule, weekdays })} />
      )}
      {rule?.kind === "monthly" && (
        <div className="space-y-1.5">
          <Label>Dates of the month</Label>
          <Toggles
            label="Dates"
            items={Array.from({ length: 31 }, (_, i) => ({ v: i + 1, l: String(i + 1) }))}
            value={rule.monthDates}
            onChange={(monthDates) => set({ ...rule, monthDates })}
          />
        </div>
      )}
      {rule?.kind === "yearly" && (
        <div className="grid grid-cols-2 gap-3">
          <NativeSelect aria-label="Month" value={rule.month} onChange={(e) => set({ ...rule, month: Number(e.target.value) })}>
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </NativeSelect>
          <Input
            aria-label="Day"
            type="number"
            min={1}
            max={31}
            value={rule.day}
            onChange={(e) => set({ ...rule, day: Math.min(31, Math.max(1, Number(e.target.value) || 1)) })}
          />
        </div>
      )}
      {rule?.kind === "periodic" && (
        <div className="flex items-center gap-2 text-sm">
          Every
          <Input
            aria-label="Interval in days"
            type="number"
            min={1}
            max={365}
            className="w-20"
            value={rule.intervalDays}
            onChange={(e) => set({ ...rule, intervalDays: Math.max(1, Number(e.target.value) || 1) })}
          />
          days
        </div>
      )}
      {rule?.kind === "custom" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            Occurs every
            <NativeSelect
              aria-label="Every"
              className="w-28"
              value={rule.every}
              onChange={(e) =>
                set({ ...rule, every: e.target.value as "week" | "month", interval: 1, nthWeeks: e.target.value === "month" ? [1] : undefined })
              }
            >
              <option value="week">week</option>
              <option value="month">month</option>
            </NativeSelect>
            {rule.every === "week" && (
              <>
                every
                <Input
                  aria-label="Every N weeks"
                  type="number"
                  min={1}
                  max={52}
                  className="w-16"
                  value={rule.interval ?? 1}
                  onChange={(e) => set({ ...rule, interval: Math.max(1, Number(e.target.value) || 1) })}
                />
                week(s)
              </>
            )}
          </div>
          {rule.every === "month" && (
            <div className="space-y-1.5">
              <Label>Week of the month</Label>
              <Toggles label="Week of month" items={NTH_ITEMS} value={rule.nthWeeks ?? [1]} onChange={(nthWeeks) => set({ ...rule, nthWeeks })} />
            </div>
          )}
          <div className="space-y-1.5">
            <Label>On</Label>
            <Toggles label="Weekdays" items={WEEKDAY_ITEMS} value={rule.weekdays} onChange={(weekdays) => set({ ...rule, weekdays })} />
          </div>
        </div>
      )}
      {rule && (
        <>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={rule.skipOffDays !== false}
              onCheckedChange={(c) => set({ ...rule, skipOffDays: c === true })}
            />
            Skip holidays{rule.kind === "daily" || rule.kind === "periodic" ? " and weekly offs" : ""}
          </label>
          <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">{describeRule(rule, endDate)}</p>
        </>
      )}
    </div>
  );
}

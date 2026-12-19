"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/native-select";
import { useWorkspace } from "@/components/workspace-context";
import { CHANNEL_LABEL, CHANNELS, type ReminderInput } from "@/lib/types";

export function RemindersEditor({ value, onChange }: { value: ReminderInput[]; onChange: (v: ReminderInput[]) => void }) {
  const { settings } = useWorkspace();
  const channels = CHANNELS.filter((c) => c !== "whatsapp" || settings.whatsappEnabled);
  const update = (i: number, patch: Partial<ReminderInput>) => onChange(value.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="space-y-2">
      {value.map((r, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <NativeSelect aria-label="Channel" className="w-40" value={r.channel} onChange={(e) => update(i, { channel: e.target.value as ReminderInput["channel"] })}>
            {channels.map((c) => (
              <option key={c} value={c}>
                {CHANNEL_LABEL[c]}
              </option>
            ))}
          </NativeSelect>
          <Input
            aria-label="Amount"
            type="number"
            min={0}
            max={1000}
            className="w-20"
            value={r.amount}
            onChange={(e) => update(i, { amount: Math.max(0, Number(e.target.value) || 0) })}
          />
          <NativeSelect aria-label="Unit" className="w-28" value={r.unit} onChange={(e) => update(i, { unit: e.target.value as ReminderInput["unit"] })}>
            <option value="minutes">minutes</option>
            <option value="hours">hours</option>
            <option value="days">days</option>
          </NativeSelect>
          <NativeSelect
            aria-label="Before or after"
            className="w-28"
            value={r.direction}
            onChange={(e) => update(i, { direction: e.target.value as ReminderInput["direction"] })}
          >
            <option value="before">before</option>
            <option value="after">after</option>
          </NativeSelect>
          <span className="text-xs text-muted-foreground">due time</span>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove reminder" onClick={() => onChange(value.filter((_, j) => j !== i))}>
            <Trash2 />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onChange([...value, { channel: "push", amount: 30, unit: "minutes", direction: "before" }])}
      >
        <Plus /> Add reminder
      </Button>
    </div>
  );
}

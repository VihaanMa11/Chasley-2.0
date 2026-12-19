"use client";

import { Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { saveGeneralAction } from "@/app/(app)/settings/actions";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { WEEKDAY_SHORT, WEEKDAYS } from "@/lib/types";
import { cn } from "@/lib/utils";
import { SectionHeader, SettingsCard } from "./section-header";

type Values = {
  name: string;
  industry: string;
  teamSize: string;
  timezone: string;
  weeklyOffs: number[];
  remarksRequired: boolean;
  attachmentRequired: boolean;
  imageRequired: boolean;
};

const TEAM_SIZE_LABEL: Record<string, string> = {
  "1-10": "1–10 people",
  "11-25": "11–25 people",
  "26-50": "26–50 people",
  "51-100": "51–100 people",
  "101-250": "101–250 people",
  "251-500": "251–500 people",
  "500+": "More than 500",
};

const INDUSTRIES = [
  "Manufacturing",
  "Trading & distribution",
  "Retail",
  "Construction & real estate",
  "IT & software",
  "Professional services",
  "Accounting & finance",
  "Healthcare",
  "Education",
  "Hospitality",
  "Logistics",
  "Other",
];

const WEEKDAY_LONG = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const RULES: { key: "remarksRequired" | "attachmentRequired" | "imageRequired"; label: string; hint: string }[] = [
  { key: "remarksRequired", label: "A remark", hint: "A short note on what was done." },
  { key: "attachmentRequired", label: "An attachment", hint: "A file or voice note, e.g. a signed copy." },
  { key: "imageRequired", label: "A photo", hint: "An image as proof of the work." },
];

export function GeneralForm({ initial, timezones }: { initial: Values; timezones: string[] }) {
  const [v, setV] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [busy, start] = useTransition();
  const set = <K extends keyof Values>(k: K, val: Values[K]) => setV((s) => ({ ...s, [k]: val }));
  const dirty = JSON.stringify(v) !== JSON.stringify(saved);

  const toggleOff = (d: number) =>
    set("weeklyOffs", v.weeklyOffs.includes(d) ? v.weeklyOffs.filter((x) => x !== d) : [...v.weeklyOffs, d].sort());

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const res = await saveGeneralAction({ ...v, industry: v.industry || null, teamSize: v.teamSize || null });
      if (!res.ok) return void toast.error(res.error);
      setSaved(v);
      toast.success("Settings saved");
    });
  };

  return (
    <form onSubmit={submit} className="max-w-3xl space-y-4">
      <SectionHeader title="General" description="Company details, working days and what a finished task needs" />

      <SettingsCard title="Company" id="company">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="g-name">Company name *</Label>
            <Input id="g-name" value={v.name} maxLength={120} required onChange={(e) => set("name", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="g-industry">Industry</Label>
            <Input id="g-industry" list="g-industries" value={v.industry} maxLength={80} placeholder="Pick or type" onChange={(e) => set("industry", e.target.value)} />
            <datalist id="g-industries">
              {INDUSTRIES.map((i) => (
                <option key={i} value={i} />
              ))}
            </datalist>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="g-size">Team size</Label>
            <NativeSelect id="g-size" value={v.teamSize} onChange={(e) => set("teamSize", e.target.value)}>
              <option value="">Not set</option>
              {Object.entries(TEAM_SIZE_LABEL).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="g-tz">Time zone</Label>
            <NativeSelect id="g-tz" value={v.timezone} onChange={(e) => set("timezone", e.target.value)} className="sm:max-w-sm">
              {timezones.map((tz) => (
                <option key={tz} value={tz}>
                  {tz.replace(/_/g, " ")}
                </option>
              ))}
            </NativeSelect>
            <p className="text-xs text-muted-foreground">Due times, reminders and daily messages follow this zone.</p>
          </div>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Weekly offs"
        id="offs"
        description="Repeating tasks skip these days (unless a task is set to keep them). One-off days go on the Holidays page."
      >
        <div role="group" aria-label="Weekly offs" className="grid grid-cols-7 gap-1 sm:flex sm:flex-wrap sm:gap-1.5">
          {WEEKDAYS.map((d) => {
            const off = v.weeklyOffs.includes(d);
            return (
              <button
                key={d}
                type="button"
                aria-pressed={off}
                aria-label={`${WEEKDAY_LONG[d]}${off ? " (off)" : ""}`}
                onClick={() => toggleOff(d)}
                className={cn(
                  "h-9 rounded-md border text-sm transition-colors sm:min-w-12 sm:px-3",
                  off ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted",
                )}
              >
                {WEEKDAY_SHORT[d]}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {v.weeklyOffs.length
            ? `Off: ${v.weeklyOffs.map((d) => WEEKDAY_LONG[d]).join(", ")}.`
            : "No weekly offs: every day is a working day."}
          {v.weeklyOffs.length === 7 && " Leave at least one working day."}
        </p>
      </SettingsCard>

      <SettingsCard title="Completing a task" id="update-rules" description="What people must add before they can mark a task as completed.">
        <ul className="divide-y">
          {RULES.map((r) => (
            <li key={r.key} className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
              <div>
                <div className="text-sm font-medium" id={`rule-${r.key}`}>
                  {r.label}
                </div>
                <div className="text-xs text-muted-foreground">{r.hint}</div>
              </div>
              <Switch aria-labelledby={`rule-${r.key}`} checked={v[r.key]} onCheckedChange={(c) => set(r.key, c)} />
            </li>
          ))}
        </ul>
      </SettingsCard>

      <div className="flex items-center gap-2">
        <Button type="submit" disabled={busy || !dirty}>
          {busy && <Loader2 className="animate-spin" />}
          Save changes
        </Button>
        {dirty && (
          <Button type="button" variant="ghost" disabled={busy} onClick={() => setV(saved)}>
            Discard
          </Button>
        )}
      </div>
    </form>
  );
}

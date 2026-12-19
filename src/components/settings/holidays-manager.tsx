"use client";

import { CalendarOff, Loader2, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { addHolidayAction, deleteHolidayAction } from "@/app/(app)/tasks/holidays/actions";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type Holiday = { id: string; name: string; date: string };

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAY_LONG = ["", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"];

function parts(date: string) {
  const d = new Date(`${date}T12:00:00Z`);
  return { day: d.getUTCDate(), month: MONTH[d.getUTCMonth()], weekday: DAY[d.getUTCDay()] };
}

export function HolidaysManager({
  holidays,
  canEdit,
  today,
  weeklyOffs,
}: {
  holidays: Holiday[];
  canEdit: boolean;
  today: string;
  weeklyOffs: number[];
}) {
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [deleting, setDeleting] = useState<Holiday | null>(null);
  const [busy, start] = useTransition();

  const years = useMemo(() => {
    const m = new Map<string, Holiday[]>();
    for (const h of holidays) {
      const y = h.date.slice(0, 4);
      m.set(y, [...(m.get(y) ?? []), h]);
    }
    // the current year first, then later years, then earlier ones
    const thisYear = today.slice(0, 4);
    return [...m.entries()].sort(([a], [b]) => {
      const rank = (y: string) => (y >= thisYear ? 0 : 1);
      return rank(a) - rank(b) || (rank(a) === 0 ? a.localeCompare(b) : b.localeCompare(a));
    });
  }, [holidays, today]);

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !date) return void toast.error("Enter a name and a date.");
    start(async () => {
      const res = await addHolidayAction({ name, date });
      if (!res.ok) return void toast.error(res.error);
      toast.success(`Added ${name.trim()}`);
      setName("");
      setDate("");
    });
  };

  const remove = (h: Holiday) =>
    start(async () => {
      const res = await deleteHolidayAction(h.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(`Removed ${h.name}`);
    });

  const offs = weeklyOffs.map((d) => WEEKDAY_LONG[d]);

  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Holidays</h1>
        <p className="text-sm text-muted-foreground">
          Days off for everyone. Repeating tasks skip them, like weekly offs
          {offs.length ? ` (${offs.join(", ")})` : ""}.
          {canEdit && (
            <>
              {" "}
              <Link href="/settings" className="underline underline-offset-2 hover:text-foreground">
                Change weekly offs
              </Link>
            </>
          )}
        </p>
      </div>

      {canEdit && (
        <form onSubmit={add} className="flex flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-1.5">
            <Label htmlFor="h-name">Holiday</Label>
            <Input id="h-name" value={name} maxLength={80} placeholder="e.g. Republic Day" onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5 sm:w-44">
            <Label htmlFor="h-date">Date</Label>
            <Input id="h-date" type="date" value={date} min="2000-01-01" max="2100-12-31" onChange={(e) => setDate(e.target.value)} />
          </div>
          <Button type="submit" disabled={busy} className="sm:mb-0.5">
            {busy ? <Loader2 className="animate-spin" /> : <Plus />}
            Add holiday
          </Button>
        </form>
      )}

      {years.length === 0 ? (
        <div className="grid place-items-center rounded-lg border border-dashed py-14 text-center">
          <CalendarOff className="size-8 text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">
            {canEdit ? "No holidays yet. Add your first one above." : "No holidays have been added yet."}
          </p>
        </div>
      ) : (
        years.map(([year, list]) => (
          <section key={year} aria-labelledby={`y-${year}`} className="space-y-2">
            <h2 id={`y-${year}`} className="flex items-baseline gap-2 text-sm font-semibold">
              {year}
              <span className="text-xs font-normal text-muted-foreground">
                {list.length} {list.length === 1 ? "holiday" : "holidays"}
              </span>
            </h2>
            <ul className="divide-y rounded-xl bg-card ring-1 ring-foreground/10">
              {list.map((h) => {
                const p = parts(h.date);
                const past = h.date < today;
                const isToday = h.date === today;
                const weekdayIso = ((new Date(`${h.date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
                return (
                  <li key={h.id} className={cn("flex items-center gap-3 px-3 py-2", past && "text-muted-foreground")}>
                    <div
                      className={cn(
                        "grid w-11 shrink-0 place-items-center rounded-md border py-1 leading-none",
                        isToday ? "border-primary bg-primary text-primary-foreground" : "bg-background",
                      )}
                    >
                      <span className="text-base font-semibold tabular-nums">{p.day}</span>
                      <span className="text-[0.65rem] uppercase">{p.month}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className={cn("truncate text-sm", !past && "font-medium")}>{h.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {p.weekday}
                        {isToday && " · today"}
                        {weeklyOffs.includes(weekdayIso) && " · falls on a weekly off"}
                      </div>
                    </div>
                    {canEdit && (
                      <Button variant="ghost" size="icon-sm" aria-label={`Remove ${h.name}`} disabled={busy} onClick={() => setDeleting(h)}>
                        <Trash2 />
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>Repeating tasks will be created on this day again.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => deleting && remove(deleting)}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

import { CircleCheck, Hourglass } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import type { ReportSummary } from "@/server/reports";
import { fmtNum, pct, summaryHref, type CountKey, type LinkCtx } from "./query";

const CARDS: { key: Exclude<CountKey, "total">; label: string; mark: React.ReactNode; hint: string }[] = [
  { key: "overdue", label: "Overdue", mark: <span className="size-2 rounded-full bg-st-overdue" />, hint: "Not done and past the due time" },
  { key: "pending", label: "Pending", mark: <span className="size-2 rounded-full bg-st-pending" />, hint: "Not started, still on time" },
  { key: "inProgress", label: "In progress", mark: <span className="size-2 rounded-full bg-st-progress" />, hint: "Started, still on time" },
  { key: "completed", label: "Completed", mark: <span className="size-2 rounded-full bg-st-done" />, hint: "Marked done" },
  { key: "inTime", label: "In time", mark: <CircleCheck className="size-3.5 text-st-done" />, hint: "Done on or before the due time" },
  { key: "delayed", label: "Delayed", mark: <Hourglass className="size-3.5 text-st-overdue" />, hint: "Done after the due time" },
];

export function KpiCards({ summary, ctx }: { summary: ReportSummary; ctx: LinkCtx }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 xl:grid-cols-6">
      {CARDS.map((c) => (
        <Link
          key={c.key}
          href={summaryHref(ctx, c.key)}
          title={`${c.hint}. Open the list.`}
          className={cn(
            "group rounded-xl bg-card p-3 ring-1 ring-foreground/10 transition-shadow outline-none hover:ring-primary/40 focus-visible:ring-2 focus-visible:ring-ring sm:p-4",
          )}
        >
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            {c.mark}
            {c.label}
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">{fmtNum(summary[c.key])}</div>
          <div className="text-xs text-muted-foreground tabular-nums">
            {pct(summary[c.key], summary.total)}% of {fmtNum(summary.total)}
          </div>
        </Link>
      ))}
    </div>
  );
}

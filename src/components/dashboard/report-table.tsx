"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, Inbox } from "lucide-react";
import { DateTime } from "luxon";
import Link from "next/link";
import { useMemo, useState } from "react";
import { UserAvatar } from "@/components/user-avatar";
import { useWorkspace } from "@/components/workspace-context";
import { fmtDate } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { ReportRow, ReportTab } from "@/server/reports";
import { FIRST_COL_LABEL, fmtNum, pct, rowHref, type CountKey, type LinkCtx } from "./query";
import { ScoreRing } from "./score-ring";

type SortKey = "label" | "total" | "score" | "overdue" | "pending" | "inProgress" | "inTime" | "delayed" | "overdueSince";
type Col = { key: SortKey; label: string; count?: CountKey; tone?: string };

const STD_COLS: Col[] = [
  { key: "total", label: "Total", count: "total" },
  { key: "score", label: "Score" },
  { key: "overdue", label: "Overdue", count: "overdue", tone: "text-st-overdue" },
  { key: "pending", label: "Pending", count: "pending" },
  { key: "inProgress", label: "In progress", count: "inProgress" },
  { key: "inTime", label: "In time", count: "inTime" },
  { key: "delayed", label: "Delayed", count: "delayed" },
];
const OVERDUE_COLS: Col[] = [
  { key: "overdue", label: "Overdue", count: "overdue", tone: "text-st-overdue" },
  { key: "score", label: "Score" },
  { key: "overdueSince", label: "Overdue since" },
  { key: "total", label: "Total", count: "total" },
];

const PEOPLE_TABS: ReportTab[] = ["employees", "delegated", "overdue"];

function RowLabel({ tab, row, meId }: { tab: ReportTab; row: ReportRow; meId: string }) {
  if (PEOPLE_TABS.includes(tab))
    return (
      <span className="flex min-w-0 items-center gap-2">
        <UserAvatar name={row.label} src={row.avatarUrl} className="size-6" />
        <span className="truncate font-medium">{row.label}</span>
        {row.key === meId && <span className="shrink-0 text-xs text-muted-foreground">(you)</span>}
      </span>
    );
  if (tab === "daily") return <span className="font-medium">{DateTime.fromISO(row.label).toFormat("ccc, d LLL yyyy")}</span>;
  if (tab === "monthly") return <span className="font-medium">{DateTime.fromISO(`${row.label}-01`).toFormat("LLLL yyyy")}</span>;
  if (!row.key) return <span className="text-muted-foreground italic">{row.label}</span>;
  return (
    <span className="flex min-w-0 items-center gap-2">
      {row.color && <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: row.color }} />}
      <span className="truncate font-medium">{row.label}</span>
    </span>
  );
}

function Count({ n, total, href, tone, showPct = true }: { n: number; total: number; href: string | null; tone?: string; showPct?: boolean }) {
  const body = (
    <>
      <span className={cn("font-medium tabular-nums", n > 0 && tone)}>{fmtNum(n)}</span>
      {showPct && <span className="text-xs text-muted-foreground tabular-nums">{pct(n, total)}%</span>}
    </>
  );
  if (!href || n === 0) return <span className="inline-flex items-baseline gap-1.5">{body}</span>;
  return (
    <Link
      href={href}
      className="-mx-1 inline-flex items-baseline gap-1.5 rounded px-1 underline-offset-4 outline-none hover:bg-muted hover:underline focus-visible:ring-2 focus-visible:ring-ring"
    >
      {body}
    </Link>
  );
}

function sortValue(r: ReportRow, k: SortKey): number | string {
  if (k === "label") return r.label.toLowerCase();
  if (k === "score") return r.score ?? -1;
  if (k === "overdueSince") return r.overdueSince ?? "9999";
  return r[k];
}

export function ReportTable({ tab, rows, ctx }: { tab: ReportTab; rows: ReportRow[]; ctx: LinkCtx }) {
  const { workspace } = useWorkspace();
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null);
  const cols = tab === "overdue" ? OVERDUE_COLS : STD_COLS;

  const sorted = useMemo(() => {
    if (!sort) return rows;
    return [...rows].sort((a, b) => {
      const x = sortValue(a, sort.key);
      const y = sortValue(b, sort.key);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [rows, sort]);

  if (rows.length === 0)
    return (
      <div className="grid place-items-center rounded-lg border border-dashed py-14 text-center">
        <Inbox className="size-8 text-muted-foreground" />
        <p className="mt-3 text-sm font-medium">{tab === "overdue" ? "Nothing overdue" : "No tasks here"}</p>
        <p className="text-sm text-muted-foreground">
          {tab === "overdue" ? "No one has overdue tasks due in this period." : "No tasks match this period and these filters."}
        </p>
      </div>
    );

  const toggle = (key: SortKey) =>
    setSort((s) => (s?.key === key ? (s.dir === -1 ? { key, dir: 1 } : null) : { key, dir: key === "label" || key === "overdueSince" ? 1 : -1 }));

  const head = (key: SortKey, label: string, align: "left" | "right") => {
    const active = sort?.key === key;
    const Icon = !active ? ArrowUpDown : sort.dir === 1 ? ArrowUp : ArrowDown;
    return (
      <th
        key={key}
        scope="col"
        aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
        className={cn("h-10 px-3 font-medium whitespace-nowrap text-muted-foreground", align === "right" ? "text-right" : "text-left")}
      >
        <button
          type="button"
          onClick={() => toggle(key)}
          className={cn("inline-flex items-center gap-1 rounded hover:text-foreground", active && "text-foreground", align === "right" && "flex-row-reverse")}
        >
          {label}
          <Icon className={cn("size-3", !active && "opacity-40")} />
        </button>
      </th>
    );
  };

  const since = (r: ReportRow) =>
    r.overdueSince ? (
      <span className="whitespace-nowrap">
        {fmtDate(r.overdueSince, workspace.timezone)}
        <span className="ml-1.5 text-xs text-muted-foreground">
          {r.overdueDays === 0 ? "today" : `${r.overdueDays} day${r.overdueDays === 1 ? "" : "s"}`}
        </span>
      </span>
    ) : (
      "—"
    );

  const cellFor = (r: ReportRow, c: Col) => {
    if (c.key === "score") return <span className="font-medium tabular-nums">{r.score ?? "–"}</span>;
    if (c.key === "overdueSince") return since(r);
    const n = r[c.key as Exclude<SortKey, "label" | "score" | "overdueSince">];
    return <Count n={n} total={r.total} href={rowHref(ctx, tab, r, c.count!)} tone={c.tone} showPct={c.key !== "total"} />;
  };

  return (
    <>
      {/* phones: one card per row */}
      <ul className="space-y-2 md:hidden">
        {sorted.map((r) => (
          <li key={r.key ?? "none"} className="rounded-xl bg-card p-3 ring-1 ring-foreground/10">
            <div className="flex items-center gap-3">
              <ScoreRing score={r.score} size={40} />
              <div className="min-w-0 flex-1">
                <RowLabel tab={tab} row={r} meId={ctx.meId} />
              </div>
              <div className="text-right text-xs text-muted-foreground">
                Total
                <div className="text-base text-foreground">
                  <Count n={r.total} total={r.total} href={rowHref(ctx, tab, r, "total")} showPct={false} />
                </div>
              </div>
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-x-2 gap-y-2.5 border-t pt-3 text-sm">
              {cols
                .filter((c) => c.key !== "total")
                .map((c) => (
                  <div key={c.key} className={cn("min-w-0", c.key === "overdueSince" && "col-span-3")}>
                    <dt className="text-xs text-muted-foreground">{c.label}</dt>
                    <dd>{cellFor(r, c)}</dd>
                  </div>
                ))}
            </dl>
          </li>
        ))}
      </ul>

      {/* tablets and up: a table */}
      <div className="hidden overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10 md:block">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/40">
            <tr>
              {head("label", FIRST_COL_LABEL[tab], "left")}
              {cols.map((c) => head(c.key, c.label, c.key === "overdueSince" ? "left" : "right"))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.key ?? "none"} className="border-b transition-colors last:border-0 hover:bg-muted/40">
                <td className="px-3 py-2">
                  <div className="flex min-w-48 items-center gap-3">
                    <ScoreRing score={r.score} size={34} />
                    <RowLabel tab={tab} row={r} meId={ctx.meId} />
                  </div>
                </td>
                {cols.map((c) => (
                  <td key={c.key} className={cn("px-3 py-2 whitespace-nowrap", c.key === "overdueSince" ? "text-left" : "text-right")}>
                    {cellFor(r, c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

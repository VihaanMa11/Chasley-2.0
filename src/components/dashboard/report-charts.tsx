"use client";

import { useRouter } from "next/navigation";
import { Bar, BarChart, CartesianGrid, Pie, PieChart, Tooltip, XAxis, YAxis, type TooltipContentProps } from "recharts";
import type { ReportRow, ReportSummary } from "@/server/reports";
import { fmtNum, pct, rowHref, type LinkCtx } from "./query";

const C = {
  overdue: "var(--st-overdue)",
  pending: "var(--st-pending)",
  inProgress: "var(--st-progress)",
  completed: "var(--st-done)",
  notDone: "color-mix(in oklch, var(--muted-foreground) 35%, transparent)",
};

type Slice = { name: string; value: number; fill: string };

function Card({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <h2 className="text-sm font-medium">{title}</h2>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Swatch({ color }: { color: string }) {
  return <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: color }} />;
}

function SliceTooltip({ active, payload, total }: Partial<TooltipContentProps> & { total: number }) {
  const p = payload?.[0];
  if (!active || !p) return null;
  const v = Number(p.value ?? 0);
  return (
    <div className="rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md">
      <div className="flex items-center gap-1.5">
        <Swatch color={String((p.payload as Slice).fill)} />
        <span className="font-medium">{p.name}</span>
      </div>
      <div className="mt-0.5 text-muted-foreground tabular-nums">
        {fmtNum(v)} · {pct(v, total)}%
      </div>
    </div>
  );
}

function Donut({ title, sub, slices, center, centerSub }: { title: string; sub: string; slices: Slice[]; center: string; centerSub: string }) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  const data = total ? slices.filter((s) => s.value > 0) : [{ name: "None", value: 1, fill: "var(--border)" }];
  return (
    <Card title={title} sub={sub}>
      <div className="flex items-center gap-4 sm:flex-col sm:items-stretch lg:flex-row lg:items-center">
        <div className="relative mx-auto size-36 shrink-0">
          <PieChart responsive style={{ width: "100%", height: "100%" }} accessibilityLayer>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              innerRadius="70%"
              outerRadius="100%"
              startAngle={90}
              endAngle={-270}
              stroke="var(--card)"
              strokeWidth={2}
              isAnimationActive={false}
            />
            {total > 0 && <Tooltip content={(p) => <SliceTooltip {...p} total={total} />} />}
          </PieChart>
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
            <div>
              <div className="text-xl font-semibold tabular-nums">{center}</div>
              <div className="text-[0.7rem] text-muted-foreground">{centerSub}</div>
            </div>
          </div>
        </div>
        <ul className="min-w-0 flex-1 space-y-1.5 text-sm">
          {slices.map((s) => (
            <li key={s.name} className="flex items-center gap-2">
              <Swatch color={s.fill} />
              <span className="flex-1 truncate">{s.name}</span>
              <span className="font-medium tabular-nums">{fmtNum(s.value)}</span>
              <span className="w-9 text-right text-xs text-muted-foreground tabular-nums">{pct(s.value, total)}%</span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

const SERIES = [
  { key: "overdue", label: "Overdue", color: C.overdue },
  { key: "pending", label: "Pending", color: C.pending },
  { key: "inProgress", label: "In progress", color: C.inProgress },
  { key: "completed", label: "Completed", color: C.completed },
] as const;

function BarTooltip({ active, payload, label }: Partial<TooltipContentProps>) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload as ReportRow;
  return (
    <div className="min-w-40 rounded-md border bg-popover px-2.5 py-2 text-xs shadow-md">
      <div className="mb-1 font-medium">{label}</div>
      {SERIES.map((s) => (
        <div key={s.key} className="flex items-center gap-1.5">
          <Swatch color={s.color} />
          <span className="flex-1 text-muted-foreground">{s.label}</span>
          <span className="tabular-nums">{fmtNum(row[s.key])}</span>
        </div>
      ))}
      <div className="mt-1 flex justify-between border-t pt-1">
        <span className="text-muted-foreground">Total</span>
        <span className="font-medium tabular-nums">{fmtNum(row.total)}</span>
      </div>
      {row.score !== null && (
        <div className="flex justify-between">
          <span className="text-muted-foreground">Score</span>
          <span className="font-medium tabular-nums">{row.score}</span>
        </div>
      )}
    </div>
  );
}

function StatusBars({
  title,
  sub,
  rows,
  onPick,
}: {
  title: string;
  sub: string;
  rows: ReportRow[];
  onPick?: (row: ReportRow) => void;
}) {
  const data = [...rows].sort((a, b) => b.total - a.total);
  const height = Math.max(120, data.length * 34 + 36);
  return (
    <Card title={title} sub={sub}>
      <div className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {SERIES.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <Swatch color={s.color} />
            {s.label}
          </span>
        ))}
      </div>
      {data.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">No tasks in this period.</p>
      ) : (
        <BarChart
          responsive
          style={{ width: "100%", height }}
          data={data}
          layout="vertical"
          margin={{ top: 4, right: 12, bottom: 4, left: 4 }}
          barCategoryGap={8}
          accessibilityLayer
        >
          <CartesianGrid horizontal={false} stroke="var(--border)" />
          <XAxis type="number" allowDecimals={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis
            type="category"
            dataKey="label"
            width={112}
            tick={{ fill: "var(--foreground)", fontSize: 12 }}
            tickFormatter={(v: string) => (v.length > 16 ? `${v.slice(0, 15)}…` : v)}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip content={(p) => <BarTooltip {...p} />} cursor={{ fill: "var(--muted)", opacity: 0.6 }} />
          {SERIES.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              stackId="status"
              fill={s.color}
              stroke="var(--card)"
              strokeWidth={1}
              maxBarSize={20}
              radius={i === SERIES.length - 1 ? [0, 4, 4, 0] : 0}
              isAnimationActive={false}
              cursor={onPick ? "pointer" : undefined}
              onClick={onPick ? (d) => onPick(d.payload as ReportRow) : undefined}
            />
          ))}
        </BarChart>
      )}
    </Card>
  );
}

export function ReportCharts({
  summary,
  byEmployee,
  byCategory,
  ctx,
}: {
  summary: ReportSummary;
  byEmployee: ReportRow[];
  byCategory: ReportRow[];
  ctx: LinkCtx;
}) {
  const router = useRouter();
  const open = summary.overdue + summary.pending + summary.inProgress;
  const done = summary.inTime + summary.delayed;
  const go = (tab: "employees" | "categories") => (row: ReportRow) => {
    const href = rowHref(ctx, tab, row, "total");
    if (href) router.push(href);
  };
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Donut
          title="Open tasks"
          sub="Not completed yet"
          center={fmtNum(open)}
          centerSub="open"
          slices={[
            { name: "Overdue", value: summary.overdue, fill: C.overdue },
            { name: "Pending", value: summary.pending, fill: C.pending },
            { name: "In progress", value: summary.inProgress, fill: C.inProgress },
          ]}
        />
        <Donut
          title="Completion"
          sub="Completed vs not completed"
          center={`${pct(summary.completed, summary.total)}%`}
          centerSub="completed"
          slices={[
            { name: "Completed", value: summary.completed, fill: C.completed },
            { name: "Not completed", value: summary.total - summary.completed, fill: C.notDone },
          ]}
        />
        <Donut
          title="Timeliness"
          sub="Completed tasks, in time vs late"
          center={`${pct(summary.inTime, done)}%`}
          centerSub="in time"
          slices={[
            { name: "In time", value: summary.inTime, fill: C.completed },
            { name: "Delayed", value: summary.delayed, fill: C.overdue },
          ]}
        />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <StatusBars title="By employee" sub="Tasks per assignee, by status" rows={byEmployee} onPick={go("employees")} />
        <StatusBars title="By category" sub="Tasks per category, by status" rows={byCategory} onPick={go("categories")} />
      </div>
    </div>
  );
}

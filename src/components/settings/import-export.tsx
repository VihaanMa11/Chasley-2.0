"use client";

import { AlertTriangle, CheckCircle2, Download, FileUp, Loader2, RotateCcw, Upload, XCircle } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { previewImportAction, runImportAction } from "@/app/(app)/settings/import-export/actions";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Scope } from "@/lib/permissions";
import { RANGE_LABEL, RANGE_PRESETS } from "@/lib/time";
import { FREQUENCY_LABEL, PRIORITY_LABEL } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { ImportFieldDef, ImportOptions, ImportPreview, ImportResult, ImportRow } from "@/server/import-export";
import { SectionHeader, SettingsCard } from "./section-header";

const VIEWS = [
  { value: "my", label: "My tasks" },
  { value: "delegated", label: "Delegated tasks" },
  { value: "subscribed", label: "In loop" },
  { value: "all", label: "All tasks" },
] as const;

const STATUSES = [
  { value: "all", label: "Any status" },
  { value: "overdue", label: "Overdue" },
  { value: "pending", label: "Pending" },
  { value: "in_progress", label: "In progress" },
  { value: "completed", label: "Completed" },
];

const MAX_FILE_BYTES = 1_800_000;
const PAGE = 300;

function ExportTasks({ scope, canSeeAll, today }: { scope: Scope; canSeeAll: boolean; today: string }) {
  const [view, setView] = useState<string>(canSeeAll ? "all" : "my");
  const [status, setStatus] = useState("all");
  const [range, setRange] = useState("all");
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const href = useMemo(() => {
    const p = new URLSearchParams({ view });
    if (status !== "all") p.set("status", status);
    if (range !== "all") p.set("range", range);
    if (range === "custom") {
      p.set("from", from);
      p.set("to", to);
    }
    return `/api/export/tasks?${p}`;
  }, [view, status, range, from, to]);

  return (
    <SettingsCard
      title="Export tasks"
      id="export-tasks"
      description={
        scope === "all"
          ? "A CSV file that opens in Excel or Google Sheets. Any task list's Export button does the same with that list's filters."
          : "Includes only tasks assigned to or by you, or to people in your team. Any task list's Export button does the same with that list's filters."
      }
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="ex-view">Tasks</Label>
          <NativeSelect id="ex-view" value={view} onChange={(e) => setView(e.target.value)}>
            {VIEWS.filter((v) => v.value !== "all" || canSeeAll).map((v) => (
              <option key={v.value} value={v.value}>
                {v.label}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ex-status">Status</Label>
          <NativeSelect id="ex-status" value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ex-range">Due date</Label>
          <NativeSelect id="ex-range" value={range} onChange={(e) => setRange(e.target.value)}>
            {RANGE_PRESETS.map((r) => (
              <option key={r} value={r}>
                {r === "all" ? "Any due date" : r === "custom" ? "Between dates…" : RANGE_LABEL[r]}
              </option>
            ))}
          </NativeSelect>
        </div>
        {range === "custom" && (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="ex-from">From</Label>
              <Input id="ex-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ex-to">To</Label>
              <Input id="ex-to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
            </div>
          </>
        )}
      </div>
      <Button asChild className="mt-4">
        <a href={href} download>
          <Download /> Download CSV
        </a>
      </Button>
    </SettingsCard>
  );
}

function ExportLogs({ today }: { today: string }) {
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const bad = !from || !to || to < from;
  return (
    <SettingsCard
      title="Export task logs"
      id="export-logs"
      description="Every update in a date range: who created, edited, commented on or changed the status of which task, and when."
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
        <div className="space-y-1.5 sm:w-44">
          <Label htmlFor="lg-from">From</Label>
          <Input id="lg-from" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="space-y-1.5 sm:w-44">
          <Label htmlFor="lg-to">To</Label>
          <Input id="lg-to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </div>
        {bad ? (
          <Button disabled>
            <Download /> Download CSV
          </Button>
        ) : (
          <Button asChild>
            <a href={`/api/export/task-logs?from=${from}&to=${to}`} download>
              <Download /> Download CSV
            </a>
          </Button>
        )}
      </div>
    </SettingsCard>
  );
}

function RowStatus({ r, opts }: { r: ImportRow; opts: ImportOptions }) {
  if (r.errors.length)
    return (
      <span className="inline-flex items-center gap-1 text-destructive">
        <XCircle className="size-3.5" /> Won&apos;t import
      </span>
    );
  if (opts.skipDuplicates && r.duplicate)
    return (
      <span className="inline-flex items-center gap-1 text-muted-foreground">
        <RotateCcw className="size-3.5" /> Skip
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 text-st-done">
      <CheckCircle2 className="size-3.5" /> Ready
    </span>
  );
}

function Importer({ fields, maxRows, canCreateLists }: { fields: ImportFieldDef[]; maxRows: number; canCreateLists: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [opts, setOpts] = useState<ImportOptions>({ makeRepeating: false, skipDuplicates: true });
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [busy, start] = useTransition();
  const [importing, setImporting] = useState(false);

  const check = (text: string, o: ImportOptions) =>
    start(async () => {
      const res = await previewImportAction(text, o);
      if (!res.ok) {
        setPreview(null);
        return void toast.error(res.error);
      }
      setPreview(res.data);
    });

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setResult(null);
    if (f.size > MAX_FILE_BYTES) {
      toast.error("That file is too big. Split it into files of up to 2,000 rows.");
      return;
    }
    const text = await f.text();
    setFile({ name: f.name, text });
    setLimit(PAGE);
    check(text, opts);
  };

  const changeOpts = (o: ImportOptions) => {
    setOpts(o);
    if (file) check(file.text, o);
  };

  const reset = () => {
    setFile(null);
    setPreview(null);
    setResult(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  const doImport = () => {
    if (!file) return;
    setImporting(true);
    start(async () => {
      const res = await runImportAction(file.text, opts);
      setImporting(false);
      if (!res.ok) return void toast.error(res.error);
      setResult(res.data);
      setPreview(null);
      toast.success(`Imported ${res.data.created.length} ${res.data.created.length === 1 ? "task" : "tasks"}`);
    });
  };

  const rows = preview ? (onlyProblems ? preview.rows.filter((r) => r.errors.length || r.warnings.length) : preview.rows) : [];

  return (
    <SettingsCard
      title="Import tasks"
      id="import"
      description="Bring tasks in from a CSV file: our own export, a file exported from another task app, or the template below."
      action={
        <Button variant="outline" size="sm" asChild>
          <a href="/api/import/template" download>
            <Download /> Template
          </a>
        </Button>
      }
    >
      <div className="space-y-4">
        <details className="group rounded-lg border" open>
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium select-none">Columns we read</summary>
          <div className="space-y-3 border-t px-3 py-3">
            <p className="text-xs text-muted-foreground">
              Header names are matched without caring about capitals or spaces. Other columns (status, task number, assigned by, completed at…) are
              ignored. A column marked * is required.
            </p>
            <ul className="divide-y text-xs" aria-label="Columns we read">
              <li className="hidden gap-3 pb-1.5 font-medium text-muted-foreground sm:grid sm:grid-cols-[8rem_1fr_1fr]" aria-hidden>
                <span>Field</span>
                <span>Headers we recognise</span>
                <span>Notes</span>
              </li>
              {fields.map((f) => (
                <li key={f.key} className="grid gap-0.5 py-1.5 sm:grid-cols-[8rem_1fr_1fr] sm:gap-3">
                  <span className="font-medium">
                    {f.label}
                    {f.required && " *"}
                  </span>
                  <span>{f.headers.map((h) => `“${h}”`).join(", ")}</span>
                  <span className="text-muted-foreground">
                    {f.key === "category" || f.key === "tags"
                      ? canCreateLists
                        ? f.note
                        : "Matched by name. You can't create new ones, so unknown names stop the row."
                      : f.note}
                  </span>
                </li>
              ))}
            </ul>
            <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
              <li>You become the assigner of every imported task, and each one starts as Pending. Imports are quiet: nobody gets a new-task notification for imported tasks.</li>
              <li>
                An export lists each occurrence of a repeating task as its own row, so Daily, Weekly, Monthly and Yearly rows come in as one-time tasks
                unless you tick “Create repeat rules” below. Periodically and Custom rows always come in as one-time tasks, because the file doesn&apos;t
                say how often they repeat.
              </li>
              <li>Up to {maxRows.toLocaleString("en-IN")} rows per file, saved as CSV (UTF-8).</li>
            </ul>
          </div>
        </details>

        {result ? (
          <div className="space-y-3 rounded-lg border p-4">
            <p className="flex items-center gap-2 text-sm font-medium">
              <CheckCircle2 className="size-4 text-st-done" />
              Imported {result.created.length} {result.created.length === 1 ? "task" : "tasks"}
              {result.created.length > 0 &&
                ` (T-${Math.min(...result.created)}${result.created.length > 1 ? ` to T-${Math.max(...result.created)}` : ""})`}
            </p>
            {(result.skipped > 0 || result.failed.length > 0) && (
              <p className="text-sm text-muted-foreground">
                {result.skipped > 0 && `${result.skipped} skipped (errors or duplicates). `}
                {result.failed.length > 0 && `${result.failed.length} couldn't be created:`}
              </p>
            )}
            {result.failed.length > 0 && (
              <ul className="space-y-1 text-sm">
                {result.failed.map((f) => (
                  <li key={f.row} className="text-destructive">
                    Row {f.row}: {f.error}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link href="/tasks/delegated">Open delegated tasks</Link>
              </Button>
              <Button variant="ghost" size="sm" onClick={reset}>
                Import another file
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <input ref={fileRef} type="file" accept=".csv,text/csv" className="sr-only" id="import-file" onChange={(e) => pick(e.target.files?.[0])} />
              <Button asChild variant={file ? "outline" : "default"}>
                <label htmlFor="import-file" className="cursor-pointer">
                  {file ? <FileUp /> : <Upload />}
                  {file ? "Choose another file" : "Choose CSV file"}
                </label>
              </Button>
              {file && <span className="min-w-0 truncate text-sm text-muted-foreground">{file.name}</span>}
              {busy && !importing && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
            </div>

            <div className="space-y-2">
              <label className="flex items-start gap-2 text-sm">
                <Checkbox className="mt-0.5" checked={opts.skipDuplicates} onCheckedChange={(c) => changeOpts({ ...opts, skipDuplicates: c })} />
                <span>
                  Skip rows that are already in the workspace
                  <span className="block text-xs text-muted-foreground">Same title, assignee and due time as an existing task, or as an earlier row.</span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox className="mt-0.5" checked={opts.makeRepeating} onCheckedChange={(c) => changeOpts({ ...opts, makeRepeating: c })} />
                <span>
                  Create repeat rules for Daily, Weekly, Monthly and Yearly rows
                  <span className="block text-xs text-muted-foreground">
                    Only when each repeating task appears once in the file. It repeats from its due date (or from today if that has passed).
                  </span>
                </span>
              </label>
            </div>
          </>
        )}

        {preview && !result && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="inline-flex items-center gap-1.5 font-medium text-st-done">
                <CheckCircle2 className="size-4" /> {preview.ready} ready
              </span>
              {preview.withErrors > 0 && (
                <span className="inline-flex items-center gap-1.5 text-destructive">
                  <XCircle className="size-4" /> {preview.withErrors} with errors
                </span>
              )}
              {preview.duplicates > 0 && (
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <RotateCcw className="size-4" /> {preview.duplicates} already there
                </span>
              )}
              <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
                <Checkbox checked={onlyProblems} onCheckedChange={setOnlyProblems} /> Only rows with notes
              </label>
            </div>
            <p className="text-xs text-muted-foreground">
              Read: {preview.matched.map((m) => `${m.label} (${m.columns.join(", ")})`).join(" · ")}
              {preview.ignored.length > 0 && <> · Ignored: {preview.ignored.join(", ")}</>}
            </p>

            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[52rem] text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr className="text-left">
                    <th className="px-2 py-2 font-medium">Row</th>
                    <th className="px-2 py-2 font-medium">Task</th>
                    <th className="px-2 py-2 font-medium">Assignee</th>
                    <th className="px-2 py-2 font-medium">Due</th>
                    <th className="px-2 py-2 font-medium">Priority</th>
                    <th className="px-2 py-2 font-medium">Category</th>
                    <th className="px-2 py-2 font-medium">Repeats</th>
                    <th className="px-2 py-2 font-medium">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y align-top">
                  {rows.slice(0, limit).map((r) => (
                    <tr key={r.row} className={cn(r.errors.length > 0 && "bg-destructive/5", !r.errors.length && opts.skipDuplicates && r.duplicate && "text-muted-foreground")}>
                      <td className="px-2 py-2 text-xs text-muted-foreground tabular-nums">{r.row}</td>
                      <td className="w-80 max-w-80 min-w-60 px-2 py-2">
                        <div className="truncate font-medium" title={r.title}>
                          {r.title || <span className="text-muted-foreground italic">no title</span>}
                        </div>
                        {[...r.errors, ...r.warnings].length > 0 && (
                          <ul className="mt-1 space-y-0.5 text-xs">
                            {r.errors.map((m) => (
                              <li key={m} className="flex gap-1 text-destructive">
                                <XCircle className="mt-0.5 size-3 shrink-0" />
                                {m}
                              </li>
                            ))}
                            {r.warnings.map((m) => (
                              <li key={m} className="flex gap-1 text-muted-foreground">
                                <AlertTriangle className="mt-0.5 size-3 shrink-0 text-st-pending" />
                                {m}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="max-w-48 truncate px-2 py-2 text-xs" title={r.assigneeLabel}>
                        {r.assigneeLabel || "—"}
                      </td>
                      <td className="px-2 py-2 text-xs whitespace-nowrap">{r.dueDate ? `${r.dueDate} ${r.dueTime}` : "—"}</td>
                      <td className="px-2 py-2 text-xs">{PRIORITY_LABEL[r.priority]}</td>
                      <td className="max-w-32 truncate px-2 py-2 text-xs">{r.categoryName ?? "—"}</td>
                      <td className="px-2 py-2 text-xs whitespace-nowrap">{r.repeat ? FREQUENCY_LABEL[r.frequency] : "One time"}</td>
                      <td className="px-2 py-2 text-xs whitespace-nowrap">
                        <RowStatus r={r} opts={opts} />
                      </td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-2 py-6 text-center text-sm text-muted-foreground">
                        Every row is ready.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {rows.length > limit && (
              <Button variant="ghost" size="sm" onClick={() => setLimit(rows.length)}>
                Show all {rows.length} rows
              </Button>
            )}

            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
              <Button onClick={doImport} disabled={busy || preview.ready === 0}>
                {importing && <Loader2 className="animate-spin" />}
                {importing ? "Importing…" : `Import ${preview.ready} ${preview.ready === 1 ? "task" : "tasks"}`}
              </Button>
              <Button variant="ghost" onClick={reset} disabled={busy}>
                Cancel
              </Button>
              {preview.withErrors > 0 && (
                <span className="text-xs text-muted-foreground">
                  {preview.withErrors} {preview.withErrors === 1 ? "row has" : "rows have"} errors and will be left out. Fix the file and choose it
                  again to include {preview.withErrors === 1 ? "it" : "them"}.
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </SettingsCard>
  );
}

export function ImportExport({
  exportScope,
  canSeeAll,
  canImport,
  canCreateLists,
  today,
  fields,
  maxRows,
}: {
  exportScope: Scope;
  canSeeAll: boolean;
  canImport: boolean;
  canCreateLists: boolean;
  today: string;
  fields: ImportFieldDef[];
  maxRows: number;
}) {
  const canExport = exportScope !== "none";
  return (
    <div className="max-w-4xl space-y-4">
      <SectionHeader title="Import & export" description="Move tasks in and out as CSV files, for reports, backups or moving from another app" />
      {canExport && <ExportTasks scope={exportScope} canSeeAll={canSeeAll} today={today} />}
      {canExport && <ExportLogs today={today} />}
      {canImport && <Importer fields={fields} maxRows={maxRows} canCreateLists={canCreateLists} />}
    </div>
  );
}

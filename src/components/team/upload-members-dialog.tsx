"use client";

import Papa from "papaparse";
import { CheckCircle2, Download, FileUp, Loader2, RotateCcw, XCircle } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { importMembersAction } from "@/app/(app)/team/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import type { ImportRowResult } from "@/server/team";
import { cn } from "@/lib/utils";
import { toMemberRows, type MemberCsvRow } from "./member-csv";
import { PasswordInput } from "./password-input";

export function UploadMembersDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [defaultPassword, setDefaultPassword] = useState("");
  const [rows, setRows] = useState<MemberCsvRow[] | null>(null);
  const [results, setResults] = useState<ImportRowResult[] | null>(null);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  // start fresh each time the dialog opens
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setFile(null);
      setRows(null);
      setResults(null);
      setDefaultPassword("");
    }
  }

  const check = () => {
    if (!file) return;
    start(async () => {
      const text = await file.text();
      const parsed = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ""), { header: true, skipEmptyLines: "greedy" });
      if (!parsed.meta.fields?.length) return void toast.error("That file has no header row.");
      const mapped = toMemberRows(parsed.data).filter((r) => Object.values(r).some(Boolean));
      if (!mapped.length) return void toast.error("No member rows found in that file.");
      if (!mapped.some((r) => r.email)) return void toast.error("We couldn't find an Email column. Use the template's headings.");
      const res = await importMembersAction({ rows: mapped, defaultPassword, commit: false });
      if (!res.ok) return void toast.error(res.error);
      setRows(mapped);
      setResults(res.data.results);
    });
  };

  const commit = () => {
    if (!rows) return;
    start(async () => {
      const res = await importMembersAction({ rows, defaultPassword, commit: true });
      if (!res.ok) return void toast.error(res.error);
      const skipped = res.data.results.filter((r) => r.status === "error").length;
      toast.success(`${res.data.added} member${res.data.added === 1 ? "" : "s"} added`, {
        description: skipped ? `${skipped} row${skipped === 1 ? "" : "s"} skipped because of problems.` : undefined,
      });
      onClose();
    });
  };

  const good = results?.filter((r) => r.status !== "error").length ?? 0;
  const bad = (results?.length ?? 0) - good;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Upload members</DialogTitle>
          <DialogDescription>
            {results ? "Check the rows below, then add the ones without problems." : "Add many people at once from a CSV file."}
          </DialogDescription>
        </DialogHeader>

        {!results ? (
          <div className="space-y-4">
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              <li>
                Download the{" "}
                <a href="/api/export/members?template=1" className="font-medium text-primary underline-offset-2 hover:underline">
                  CSV template
                </a>{" "}
                and fill in one person per row. Only first name and email are required.
              </li>
              <li>Role is Admin, Manager, Team member or one of your custom roles. Reports to is the manager&apos;s email.</li>
              <li>Leave Password empty to use the password below.</li>
            </ol>
            <button
              type="button"
              onClick={() => input.current?.click()}
              className={cn(
                "flex w-full flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-8 text-center transition-colors hover:bg-muted/50",
                file && "border-primary/50 bg-accent/30",
              )}
            >
              <FileUp className="size-7 text-muted-foreground" />
              <span className="text-sm font-medium">{file ? file.name : "Choose a CSV file"}</span>
              <span className="text-xs text-muted-foreground">{file ? `${Math.ceil(file.size / 1024)} KB · click to change` : "Up to 500 members"}</span>
            </button>
            <input
              ref={input}
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              aria-label="CSV file"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <div className="space-y-1.5">
              <Label htmlFor="up-pw">Password for rows without one</Label>
              <PasswordInput id="up-pw" value={defaultPassword} onChange={setDefaultPassword} canGenerate required={false} placeholder="Optional" />
              <p className="text-xs text-muted-foreground">At least 8 characters. Everyone using it should change it from their profile.</p>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2 text-sm">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-st-done/12 px-2.5 py-0.5 font-medium text-[color-mix(in_oklch,var(--st-done),black_20%)]">
                <CheckCircle2 className="size-3.5" /> {good} ready
              </span>
              {bad > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-destructive/10 px-2.5 py-0.5 font-medium text-destructive">
                  <XCircle className="size-3.5" /> {bad} with problems
                </span>
              )}
            </div>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Line</th>
                    <th className="px-3 py-2 font-medium">Member</th>
                    <th className="hidden px-3 py-2 font-medium sm:table-cell">Role</th>
                    <th className="hidden px-3 py-2 font-medium md:table-cell">Reports to</th>
                    <th className="px-3 py-2 font-medium">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {results.map((r) => (
                    <tr key={r.line} className={cn(r.status === "error" && "bg-destructive/5")}>
                      <td className="px-3 py-2 align-top font-mono text-xs text-muted-foreground">{r.line}</td>
                      <td className="max-w-56 px-3 py-2 align-top">
                        <div className="truncate font-medium">{r.name || "—"}</div>
                        <div className="truncate text-xs text-muted-foreground">{r.email || "no email"}</div>
                      </td>
                      <td className="hidden px-3 py-2 align-top sm:table-cell">{r.role}</td>
                      <td className="hidden max-w-48 truncate px-3 py-2 align-top text-muted-foreground md:table-cell">{r.reportsTo || "—"}</td>
                      <td className="px-3 py-2 align-top">
                        {r.status === "error" ? (
                          <ul className="space-y-0.5 text-xs text-destructive">
                            {r.errors.map((e) => (
                              <li key={e}>{e}</li>
                            ))}
                          </ul>
                        ) : (
                          <span className="text-xs font-medium text-st-done">{r.status === "readd" ? "Will be added back" : "New member"}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          {results ? (
            <Button type="button" variant="ghost" onClick={() => setResults(null)}>
              <RotateCcw /> Choose another file
            </Button>
          ) : (
            <Button type="button" variant="ghost" asChild>
              <a href="/api/export/members?template=1">
                <Download /> Template
              </a>
            </Button>
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            {results ? (
              <Button type="button" onClick={commit} disabled={pending || good === 0}>
                {pending && <Loader2 className="animate-spin" />}
                Add {good} member{good === 1 ? "" : "s"}
              </Button>
            ) : (
              <Button type="button" onClick={check} disabled={pending || !file}>
                {pending && <Loader2 className="animate-spin" />}
                Check file
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

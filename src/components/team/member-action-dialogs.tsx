"use client";

import { AlertTriangle, Loader2 } from "lucide-react";
import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  deleteAllTasksAction,
  memberTaskSummaryAction,
  reassignAllTasksAction,
  removeMemberAction,
  resetPasswordAction,
} from "@/app/(app)/team/actions";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useWorkspace } from "@/components/workspace-context";
import { PasswordInput } from "./password-input";
import { descendantsOf, type TeamMember } from "./types";

export type MemberDialogKind = "reassign" | "password" | "deleteTasks" | "remove";

type Summary = { openTasks: number; repeating: number };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Load the member's open-task and repeating-task counts while a dialog is open. */
function useSummary(member: TeamMember | null, enabled: boolean) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [forMember, setForMember] = useState(member);
  if (forMember !== member) {
    setForMember(member);
    setSummary(null);
    setError(null);
  }
  useEffect(() => {
    if (!member || !enabled) return;
    let live = true;
    memberTaskSummaryAction(member.id).then((res) => {
      if (!live) return;
      if (res.ok) setSummary(res.data);
      else setError(res.error);
    });
    return () => {
      live = false;
    };
  }, [member, enabled]);
  return { summary, error };
}

function Counting() {
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="size-4 animate-spin" /> Counting their tasks…
    </p>
  );
}

export function MemberActionDialogs({
  state,
  editScope,
  onClose,
  onSwitch,
}: {
  state: { kind: MemberDialogKind; member: TeamMember } | null;
  editScope: string;
  onClose: () => void;
  onSwitch: (kind: MemberDialogKind) => void;
}) {
  const member = state?.member ?? null;
  return (
    <>
      <ReassignDialog member={state?.kind === "reassign" ? member : null} editScope={editScope} onClose={onClose} />
      <PasswordDialog member={state?.kind === "password" ? member : null} onClose={onClose} />
      <DeleteTasksDialog member={state?.kind === "deleteTasks" ? member : null} onClose={onClose} />
      <RemoveDialog member={state?.kind === "remove" ? member : null} onClose={onClose} onReassign={() => onSwitch("reassign")} />
    </>
  );
}

function ReassignDialog({ member, editScope, onClose }: { member: TeamMember | null; editScope: string; onClose: () => void }) {
  const ws = useWorkspace();
  const { summary, error } = useSummary(member, !!member);
  const [to, setTo] = useState("");
  const [pending, start] = useTransition();
  const [forMember, setForMember] = useState(member);
  if (forMember !== member) {
    setForMember(member);
    setTo("");
  }

  const options = useMemo(() => {
    if (!member) return [];
    const mine = editScope === "all" ? null : descendantsOf(ws.members, ws.me.id).add(ws.me.id);
    return ws.members.filter((m) => m.id !== member.id && m.taskAccess && (!mine || mine.has(m.id)));
  }, [ws.members, ws.me.id, member, editScope]);

  const nothing = summary && summary.openTasks === 0 && summary.repeating === 0;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!member || !to) return;
    start(async () => {
      const res = await reassignAllTasksAction(member.id, to);
      if (!res.ok) return void toast.error(res.error);
      const { tasks, series, toName } = res.data;
      toast.success(`Moved ${plural(tasks, "task")} to ${toName}`, {
        description: series ? `${plural(series, "repeating task")} will now be created for them.` : undefined,
      });
      onClose();
    });
  };

  return (
    <Dialog open={!!member} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reassign {member?.firstName}&apos;s tasks</DialogTitle>
          <DialogDescription>Moves every open task (pending, in progress or overdue) and their repeating tasks to someone else.</DialogDescription>
        </DialogHeader>
        <form id="reassign-form" onSubmit={submit} className="space-y-4">
          {error ? (
            <p className="text-sm text-destructive">{error}</p>
          ) : !summary ? (
            <Counting />
          ) : (
            <p className="rounded-lg bg-muted px-3 py-2 text-sm">
              {nothing ? (
                <>{member?.name} has no open or repeating tasks.</>
              ) : (
                <>
                  <span className="font-medium">{plural(summary.openTasks, "open task")}</span>
                  {summary.repeating > 0 && (
                    <>
                      {" "}and <span className="font-medium">{plural(summary.repeating, "repeating task")}</span>
                    </>
                  )}{" "}
                  will move. Completed tasks stay with {member?.firstName}.
                </>
              )}
            </p>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="reassign-to">Give them to *</Label>
            <NativeSelect id="reassign-to" value={to} onChange={(e) => setTo(e.target.value)} required>
              <option value="">Choose a member</option>
              {options.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id === ws.me.id ? `${m.name} (me)` : m.name}
                </option>
              ))}
            </NativeSelect>
            <p className="text-xs text-muted-foreground">Only members with task access are listed. Each moved task records the change in its history.</p>
          </div>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="reassign-form" disabled={pending || !to || !summary || !!nothing}>
            {pending && <Loader2 className="animate-spin" />}
            Reassign tasks
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PasswordDialog({ member, onClose }: { member: TeamMember | null; onClose: () => void }) {
  const [pw, setPw] = useState("");
  const [pending, start] = useTransition();
  const [forMember, setForMember] = useState(member);
  if (forMember !== member) {
    setForMember(member);
    setPw("");
  }
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!member) return;
    start(async () => {
      const res = await resetPasswordAction(member.id, pw);
      if (!res.ok) return void toast.error(res.error);
      toast.success(`New password set for ${res.data.name}`, { description: "Share it with them. They were signed out on every device." });
      onClose();
    });
  };
  return (
    <Dialog open={!!member} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reset {member?.firstName}&apos;s password</DialogTitle>
          <DialogDescription>
            Set a new password for {member?.email}. They&apos;ll be signed out everywhere and need the new password to sign in.
          </DialogDescription>
        </DialogHeader>
        <form id="password-form" onSubmit={submit} className="space-y-1.5">
          <Label htmlFor="reset-pw">New password *</Label>
          <PasswordInput id="reset-pw" value={pw} onChange={setPw} canGenerate />
          <p className="text-xs text-muted-foreground">At least 8 characters.</p>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="password-form" disabled={pending || pw.length < 8}>
            {pending && <Loader2 className="animate-spin" />}
            Set password
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteTasksDialog({ member, onClose }: { member: TeamMember | null; onClose: () => void }) {
  const { summary, error } = useSummary(member, !!member);
  const [stopRepeating, setStopRepeating] = useState(true);
  const [pending, start] = useTransition();
  const [forMember, setForMember] = useState(member);
  if (forMember !== member) {
    setForMember(member);
    setStopRepeating(true);
  }
  const nothing = summary && summary.openTasks === 0 && (summary.repeating === 0 || !stopRepeating);
  const confirm = () => {
    if (!member) return;
    start(async () => {
      const res = await deleteAllTasksAction(member.id, stopRepeating && (summary?.repeating ?? 0) > 0);
      if (!res.ok) return void toast.error(res.error);
      toast.success(`Deleted ${plural(res.data.tasks, "task")}`, {
        description: res.data.series ? `${plural(res.data.series, "repeating task")} stopped.` : "You can restore them from Deleted tasks.",
      });
      onClose();
    });
  };
  return (
    <Dialog open={!!member} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete {member?.firstName}&apos;s open tasks?</DialogTitle>
          <DialogDescription>Completed tasks are kept. Deleted tasks can be restored from Deleted tasks.</DialogDescription>
        </DialogHeader>
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : !summary ? (
          <Counting />
        ) : (
          <div className="space-y-3">
            <p className="flex items-start gap-2 rounded-lg bg-destructive/8 px-3 py-2 text-sm">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
              {summary.openTasks === 0 ? (
                <span>{member?.name} has no open tasks.</span>
              ) : (
                <span>
                  This deletes <span className="font-medium">{plural(summary.openTasks, "open task")}</span> assigned to {member?.name}.
                </span>
              )}
            </p>
            {summary.repeating > 0 && (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={stopRepeating} onCheckedChange={(c) => setStopRepeating(c === true)} />
                Also stop their {plural(summary.repeating, "repeating task")}
              </label>
            )}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" onClick={confirm} disabled={pending || !summary || !!nothing}>
            {pending && <Loader2 className="animate-spin" />}
            {summary?.openTasks ? `Delete ${plural(summary.openTasks, "task")}` : "Stop repeating tasks"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RemoveDialog({ member, onClose, onReassign }: { member: TeamMember | null; onClose: () => void; onReassign: () => void }) {
  const ws = useWorkspace();
  const { summary } = useSummary(member, !!member);
  const [pending, start] = useTransition();
  const reports = member ? ws.members.filter((m) => m.reportsTo === member.id).length : 0;
  const hasWork = !!summary && (summary.openTasks > 0 || summary.repeating > 0);
  const confirm = () => {
    if (!member) return;
    start(async () => {
      const res = await removeMemberAction(member.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(`${res.data.name} was removed`, {
        description: res.data.series ? `${plural(res.data.series, "repeating task")} stopped.` : undefined,
      });
      onClose();
    });
  };
  return (
    <Dialog open={!!member} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Remove {member?.name}?</DialogTitle>
          <DialogDescription>They lose access right away and are signed out on every device.</DialogDescription>
        </DialogHeader>
        <ul className="list-disc space-y-1.5 pl-5 text-sm">
          <li>Their tasks stay as they are, with their history.</li>
          <li>
            {summary ? (
              summary.repeating > 0 ? (
                <>
                  Their <span className="font-medium">{plural(summary.repeating, "repeating task")}</span> will stop creating new copies.
                </>
              ) : (
                "They have no repeating tasks."
              )
            ) : (
              "Repeating tasks assigned to them stop creating new copies."
            )}
          </li>
          {reports > 0 && (
            <li>
              {plural(reports, "person", "people")} reporting to them will report to {member?.reportsToName ?? "no one"} instead.
            </li>
          )}
          <li>You can add them back later with the same email.</li>
        </ul>
        {hasWork && member?.canEdit && (
          <p className="rounded-lg bg-muted px-3 py-2 text-sm">
            {summary.openTasks > 0 ? `${plural(summary.openTasks, "open task")} still with them. ` : ""}
            To keep this work going, reassign their tasks first.
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {hasWork && member?.canEdit && (
            <Button type="button" variant="secondary" onClick={onReassign}>
              Reassign tasks first
            </Button>
          )}
          <Button type="button" variant="destructive" onClick={confirm} disabled={pending}>
            {pending && <Loader2 className="animate-spin" />}
            Remove member
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

"use client";

import {
  CheckCircle2,
  ChevronLeft,
  Globe,
  Inbox,
  Loader2,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users2,
} from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { deleteGroupAction } from "@/app/(app)/groups/actions";
import { changeStatusAction, deleteTasksAction } from "@/app/(app)/tasks/actions";
import { STATUS_DOT } from "@/components/tasks/status";
import { useTaskDialog } from "@/components/tasks/task-dialog-context";
import { TaskList } from "@/components/tasks/task-list";
import { useQueryParams } from "@/components/tasks/use-query-params";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { UserAvatar } from "@/components/user-avatar";
import { useMemberMap, useWorkspace } from "@/components/workspace-context";
import { cn } from "@/lib/utils";
import type { GroupSummary } from "@/server/groups";
import type { StatusTab, TaskRow } from "@/server/tasks";
import { GroupAvatar } from "./group-avatar";
import { GroupDialog } from "./group-dialog";
import { SearchBox } from "./search-box";

type Counts = { overdue: number; pending: number; in_progress: number; completed: number; total: number };

const TABS: { key: StatusTab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "overdue", label: "Overdue" },
  { key: "pending", label: "Pending" },
  { key: "in_progress", label: "In Progress" },
  { key: "completed", label: "Completed" },
];

export function GroupsView({
  groups,
  selectedId,
  selected,
  rows,
  counts,
  status,
  q,
  canCreate,
  canBulkDelete,
}: {
  groups: GroupSummary[];
  selectedId: string | null;
  selected: GroupSummary | null;
  rows: TaskRow[];
  counts: Counts;
  status: StatusTab;
  q: string;
  canCreate: boolean;
  canBulkDelete: boolean;
}) {
  const { set, pending: navigating } = useQueryParams();
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<{ open: boolean; group: GroupSummary | null }>({ open: false, group: null });

  const shown = useMemo(() => {
    const s = search.trim().toLowerCase();
    return s ? groups.filter((g) => g.name.toLowerCase().includes(s) || g.description?.toLowerCase().includes(s)) : groups;
  }, [groups, search]);

  const select = (id: string | null) => set({ group: id, status: null, q: null });

  return (
    <div className="space-y-4 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Groups</h1>
          <p className="text-sm text-muted-foreground">Shared spaces where a team keeps its tasks together</p>
        </div>
        {canCreate && (
          <Button size="sm" onClick={() => setDialog({ open: true, group: null })}>
            <Plus /> New group
          </Button>
        )}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside className={cn("overflow-hidden rounded-lg border bg-card lg:sticky lg:top-18", selectedId && "hidden lg:block")} aria-label="Groups">
          <div className="border-b p-2">
            <div className="relative">
              <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search groups" className="h-8 pl-8" aria-label="Search groups" />
            </div>
          </div>
          {groups.length === 0 ? (
            <div className="grid place-items-center px-4 py-12 text-center">
              <Users2 className="size-8 text-muted-foreground" />
              <p className="mt-3 text-sm text-muted-foreground">
                {canCreate ? "No groups yet. Create one to share tasks with a team." : "You are not in any group yet."}
              </p>
            </div>
          ) : shown.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">No group matches “{search}”.</p>
          ) : (
            <ul className="max-h-[calc(100svh-14rem)] divide-y overflow-y-auto">
              {shown.map((g) => {
                const active = g.id === selectedId;
                return (
                  <li key={g.id}>
                    <button
                      onClick={() => select(g.id)}
                      aria-current={active ? "true" : undefined}
                      className={cn("flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/50", active && "bg-accent/60 hover:bg-accent/60")}
                    >
                      <GroupAvatar name={g.name} id={g.id} src={g.imageUrl} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className={cn("truncate text-sm", active ? "font-semibold" : "font-medium")}>{g.name}</span>
                          {g.isPublic ? (
                            <Globe className="size-3 shrink-0 text-muted-foreground" aria-label="Public" />
                          ) : (
                            <Lock className="size-3 shrink-0 text-muted-foreground" aria-label="Private" />
                          )}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {g.memberIds.length} {g.memberIds.length === 1 ? "member" : "members"} · {g.openCount} open
                        </span>
                      </span>
                      {g.overdueCount > 0 && (
                        <span className="rounded-full bg-st-overdue/12 px-1.5 text-[0.7rem] font-medium text-st-overdue" title={`${g.overdueCount} overdue`}>
                          {g.overdueCount}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        <section className={cn("min-w-0", !selectedId && "hidden lg:block")}>
          {selected ? (
            <GroupPanel
              key={selected.id}
              group={selected}
              rows={rows}
              counts={counts}
              status={status}
              q={q}
              navigating={navigating}
              canBulkDelete={canBulkDelete}
              onBack={() => select(null)}
              onEdit={() => setDialog({ open: true, group: selected })}
              onDeleted={() => select(null)}
              setParams={set}
            />
          ) : selectedId ? (
            <div className="space-y-3">
              <BackButton onClick={() => select(null)} />
              <div className="grid place-items-center rounded-lg border border-dashed py-16 text-center">
                <Users2 className="size-8 text-muted-foreground" />
                <p className="mt-3 text-sm text-muted-foreground">This group doesn&apos;t exist or you are not in it.</p>
              </div>
            </div>
          ) : (
            <div className="grid place-items-center rounded-lg border border-dashed py-24 text-center">
              <Users2 className="size-8 text-muted-foreground" />
              <p className="mt-3 text-sm text-muted-foreground">Pick a group on the left to see its tasks.</p>
            </div>
          )}
        </section>
      </div>

      <GroupDialog
        open={dialog.open}
        onOpenChange={(o) => setDialog((d) => ({ ...d, open: o }))}
        group={dialog.group}
        onSaved={(id) => {
          if (!dialog.group) select(id);
        }}
      />
    </div>
  );
}

function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="ghost" size="sm" className="-ml-2 lg:hidden" onClick={onClick}>
      <ChevronLeft /> All groups
    </Button>
  );
}

function GroupPanel({
  group,
  rows,
  counts,
  status,
  q,
  navigating,
  canBulkDelete,
  onBack,
  onEdit,
  onDeleted,
  setParams,
}: {
  group: GroupSummary;
  rows: TaskRow[];
  counts: Counts;
  status: StatusTab;
  q: string;
  navigating: boolean;
  canBulkDelete: boolean;
  onBack: () => void;
  onEdit: () => void;
  onDeleted: () => void;
  setParams: (patch: Record<string, string | null>) => void;
}) {
  const { settings } = useWorkspace();
  const memberMap = useMemberMap();
  const { openCreate, openTask } = useTaskDialog();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [rowsSeen, setRowsSeen] = useState(rows);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, start] = useTransition();

  // a fresh list (new tab, search or refresh) clears the selection
  if (rows !== rowsSeen) {
    setRowsSeen(rows);
    setSelected(new Set());
  }

  const members = group.memberIds.map((id) => memberMap.get(id)).filter((m) => !!m);
  const needsExtras = settings.remarksRequired || settings.attachmentRequired || settings.imageRequired;

  const quickStatus = (row: TaskRow, to: "in_progress" | "completed") => {
    if (to === "completed" && needsExtras) return openTask(row.seqNo);
    start(async () => {
      const res = await changeStatusAction(row.id, to);
      if (!res.ok) return void toast.error(res.error);
      toast.success(`T-${row.seqNo} ${to === "completed" ? "completed" : "started"}`);
    });
  };
  const bulk = (fn: () => Promise<{ ok: boolean; error?: string }>, msg: string) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) return void toast.error(res.error ?? "Something went wrong.");
      toast.success(msg);
      setSelected(new Set());
    });

  return (
    <div className="space-y-4">
      <BackButton onClick={onBack} />
      <div className="flex flex-wrap items-start gap-3 rounded-lg border bg-card p-4">
        <GroupAvatar name={group.name} id={group.id} src={group.imageUrl} className="size-12" />
        <div className="min-w-0 flex-1 basis-56">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-lg font-semibold tracking-tight">{group.name}</h2>
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[0.7rem] font-medium text-muted-foreground">
              {group.isPublic ? <Globe className="size-3" /> : <Lock className="size-3" />}
              {group.isPublic ? "Public" : "Private"}
            </span>
          </div>
          {group.description && <p className="mt-0.5 text-sm whitespace-pre-line text-muted-foreground">{group.description}</p>}
          <Popover>
            <PopoverTrigger asChild>
              <button className="mt-2 flex items-center gap-2 rounded-md py-0.5 pr-1.5 text-xs text-muted-foreground hover:text-foreground">
                <span className="flex -space-x-1.5">
                  {members.slice(0, 6).map((m) => (
                    <UserAvatar key={m.id} name={m.name} src={m.avatarUrl} className="size-6 ring-2 ring-card" />
                  ))}
                </span>
                {members.length} {members.length === 1 ? "member" : "members"}
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 p-0">
              <div className="border-b px-3 py-2 text-xs font-medium text-muted-foreground">Members</div>
              {members.length === 0 ? (
                <p className="px-3 py-4 text-sm text-muted-foreground">No members yet.</p>
              ) : (
                <ul className="max-h-72 overflow-y-auto py-1">
                  {members.map((m) => (
                    <li key={m.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                      <UserAvatar name={m.name} src={m.avatarUrl} className="size-6" />
                      <span className="truncate">{m.name}</span>
                    </li>
                  ))}
                </ul>
              )}
            </PopoverContent>
          </Popover>
        </div>
        <div className="flex items-center gap-2">
          {group.canAddTask && (
            <Button size="sm" onClick={() => openCreate({ groupId: group.id })}>
              <Plus /> New task
            </Button>
          )}
          {group.canManage && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon-sm" aria-label="Group options">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={onEdit}>
                  <Pencil /> Edit group
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
                  <Trash2 /> Delete group
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      <div role="tablist" aria-label="Status" className="flex gap-1 overflow-x-auto border-b">
        {TABS.map(({ key, label }) => {
          const n = key === "all" ? counts.total : counts[key];
          const active = status === key;
          return (
            <button
              key={key}
              role="tab"
              aria-selected={active}
              onClick={() => setParams({ status: key === "all" ? null : key })}
              className={cn(
                "-mb-px flex items-center gap-2 border-b-2 px-3 py-2 text-sm whitespace-nowrap transition-colors",
                active ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {key !== "all" && <span className={cn("size-2 rounded-full", STATUS_DOT[key])} />}
              {label}
              <span className={cn("rounded-full px-1.5 text-xs", active ? "bg-primary text-primary-foreground" : "bg-muted")}>{n}</span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2">
        <SearchBox value={q} onCommit={(t) => setParams({ q: t || null })} placeholder="Search title or T-number" label="Search group tasks" />
        {navigating && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-accent/40 px-3 py-2 text-sm">
          <span className="font-medium">{selected.size} selected</span>
          {!needsExtras && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                bulk(async () => {
                  for (const id of selected) {
                    const r = await changeStatusAction(id, "completed");
                    if (!r.ok) return r;
                  }
                  return { ok: true };
                }, "Completed")
              }
            >
              <CheckCircle2 /> Complete
            </Button>
          )}
          {(canBulkDelete || selected.size === 1) && (
            <Button size="sm" variant="destructive" disabled={busy} onClick={() => bulk(() => deleteTasksAction([...selected]), "Deleted")}>
              <Trash2 /> Delete
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        </div>
      )}

      {rows.length === 0 ? (
        <div className="grid place-items-center rounded-lg border border-dashed py-16 text-center">
          <Inbox className="size-8 text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">
            {counts.total === 0 && !q ? "No tasks in this group yet." : "No tasks match this tab or search."}
          </p>
        </div>
      ) : (
        <TaskList
          rows={rows}
          view="group"
          busy={busy}
          selected={selected}
          onSelect={(id, on) =>
            setSelected((s) => {
              const n = new Set(s);
              if (on) n.add(id);
              else n.delete(id);
              return n;
            })
          }
          onQuickStatus={quickStatus}
        />
      )}
      {rows.length >= 500 && <p className="text-center text-xs text-muted-foreground">Showing the first 500 tasks. Use the tabs or search to narrow them.</p>}

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{group.name}”?</AlertDialogTitle>
            <AlertDialogDescription>The group goes away for everyone. Its tasks are kept and stay with the people they are assigned to.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                start(async () => {
                  const res = await deleteGroupAction(group.id);
                  if (!res.ok) return void toast.error(res.error);
                  toast.success("Group deleted");
                  onDeleted();
                })
              }
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

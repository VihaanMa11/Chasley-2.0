"use client";

import {
  ArrowRightLeft,
  Download,
  KeyRound,
  ListX,
  Loader2,
  MoreHorizontal,
  Pencil,
  Search,
  Upload,
  UserMinus,
  UserPlus,
  Users,
  UserCheck,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useQueryParams } from "@/components/tasks/use-query-params";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { UserAvatar } from "@/components/user-avatar";
import { useWorkspace } from "@/components/workspace-context";
import { ROLE_LABEL, ROLES } from "@/lib/types";
import type { MemberFilters } from "@/server/team";
import { MemberActionDialogs, type MemberDialogKind } from "./member-action-dialogs";
import { MemberFormDialog, type MemberFormMode } from "./member-form-dialog";
import { RoleBadge } from "./role-badge";
import type { CustomRoleOption, TeamMember } from "./types";
import { UploadMembersDialog } from "./upload-members-dialog";

export function TeamView({
  members,
  counts,
  filters,
  customRoles,
  canAdd,
  canExport,
  editScope,
  teamOnly,
}: {
  members: TeamMember[];
  counts: { active: number; withTaskAccess: number };
  filters: MemberFilters;
  customRoles: CustomRoleOption[];
  canAdd: boolean;
  canExport: boolean;
  editScope: string;
  teamOnly: boolean;
}) {
  const ws = useWorkspace();
  const { set, pending: navigating, params } = useQueryParams();
  const [q, setQ] = useState(filters.q ?? "");
  const [form, setForm] = useState<MemberFormMode | null>(null);
  const [dialog, setDialog] = useState<{ kind: MemberDialogKind; member: TeamMember } | null>(null);
  const [uploading, setUploading] = useState(false);

  // keep the box in step when the URL changes (back button, "Clear")
  const [urlQ, setUrlQ] = useState(filters.q);
  if (urlQ !== filters.q) {
    setUrlQ(filters.q);
    setQ(filters.q ?? "");
  }
  useEffect(() => {
    if (q === (filters.q ?? "")) return;
    const t = setTimeout(() => set({ q }), 300);
    return () => clearTimeout(t);
  }, [q, filters.q, set]);

  // people who have someone reporting to them
  const managers = useMemo(() => {
    const ids = new Set(ws.members.map((m) => m.reportsTo).filter(Boolean));
    return ws.members.filter((m) => ids.has(m.id));
  }, [ws.members]);

  const filtered = !!(filters.role || filters.manager || filters.access || filters.q);
  const exportHref = `/api/export/members${params.toString() ? `?${params.toString()}` : ""}`;
  const open = (kind: MemberDialogKind, member: TeamMember) => setDialog({ kind, member });

  return (
    // bottom padding keeps the last row's menu clear of the floating "create task" button
    <div className="space-y-4 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">My Team</h1>
          <p className="text-sm text-muted-foreground">
            {teamOnly ? "You and the people who report to you" : "Everyone in the workspace and who they report to"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canAdd && (
            <Button variant="outline" size="sm" onClick={() => setUploading(true)}>
              <Upload /> Upload
            </Button>
          )}
          {canExport && (
            <Button variant="outline" size="sm" asChild>
              <a href={exportHref}>
                <Download /> Export
              </a>
            </Button>
          )}
          {canAdd && (
            <Button size="sm" onClick={() => setForm({ mode: "create" })}>
              <UserPlus /> Add member
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:flex">
        <Stat icon={Users} label="Active members" value={counts.active} />
        <Stat icon={UserCheck} label="With task access" value={counts.withTaskAccess} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or phone" className="h-8 pl-8" aria-label="Search members" />
        </div>
        <NativeSelect aria-label="Role" className="w-[calc(50%-0.25rem)] sm:w-40" value={filters.role ?? ""} onChange={(e) => set({ role: e.target.value })}>
          <option value="">All roles</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
          {customRoles.length > 0 && (
            <optgroup label="Custom roles">
              {customRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </optgroup>
          )}
        </NativeSelect>
        <NativeSelect aria-label="Reporting manager" className="w-[calc(50%-0.25rem)] sm:w-48" value={filters.manager ?? ""} onChange={(e) => set({ manager: e.target.value })}>
          <option value="">Any manager</option>
          <option value="none">No manager</option>
          {managers.map((m) => (
            <option key={m.id} value={m.id}>
              Reports to {m.id === ws.me.id ? "me" : m.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Task access" className="w-[calc(50%-0.25rem)] sm:w-44" value={filters.access ?? ""} onChange={(e) => set({ access: e.target.value })}>
          <option value="">Any task access</option>
          <option value="yes">Has task access</option>
          <option value="no">No task access</option>
        </NativeSelect>
        {filtered && (
          <Button variant="ghost" size="sm" onClick={() => set({ role: null, manager: null, access: null, q: null })}>
            <X /> Clear
          </Button>
        )}
        {navigating && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        <span className="ml-auto text-xs text-muted-foreground">
          {members.length} {members.length === 1 ? "person" : "people"}
        </span>
      </div>

      {members.length === 0 ? (
        <div className="grid place-items-center rounded-lg border border-dashed py-16 text-center">
          <Users className="size-8 text-muted-foreground" />
          <p className="mt-3 text-sm font-medium">{filtered ? "No one matches these filters" : "No members yet"}</p>
          <p className="text-sm text-muted-foreground">{filtered ? "Try another role, manager or search." : "Add your first teammate to start delegating."}</p>
        </div>
      ) : (
        <>
          {/* phones: one card per person */}
          <ul className="divide-y overflow-hidden rounded-lg border bg-card md:hidden">
            {members.map((m) => (
              <li key={m.id} className="flex items-start gap-3 px-3 py-3">
                <UserAvatar name={m.name} src={m.avatarUrl} className="mt-0.5 size-9" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium">{m.name}</span>
                    {m.isMe && <span className="text-xs text-muted-foreground">(you)</span>}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">{m.email}</div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <RoleBadge role={m.role} customName={m.customRoleName} />
                    {!m.taskAccess && <NoAccess />}
                    {m.phone && (
                      <a href={`tel:${m.countryCode}${m.phone}`} className="hover:text-foreground">
                        {m.countryCode} {m.phone}
                      </a>
                    )}
                    {m.reportsToName && <span>Reports to {m.reportsToName}</span>}
                  </div>
                </div>
                <RowMenu member={m} onPick={open} onEdit={() => setForm({ mode: "edit", member: m })} />
              </li>
            ))}
          </ul>

          {/* tablets and up: a table */}
          <div className="hidden overflow-hidden rounded-lg border bg-card md:block">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Member</th>
                  <th className="px-3 py-2.5 font-medium">Mobile</th>
                  <th className="px-3 py-2.5 font-medium">Reports to</th>
                  <th className="px-3 py-2.5 font-medium">Role</th>
                  <th className="w-12 px-3 py-2.5">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {members.map((m) => (
                  <tr key={m.id} className="hover:bg-muted/40">
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-3">
                        <UserAvatar name={m.name} src={m.avatarUrl} className="size-8" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-medium">{m.name}</span>
                            {m.isMe && <span className="text-xs text-muted-foreground">(you)</span>}
                            {!m.taskAccess && <NoAccess />}
                          </div>
                          <div className="truncate text-xs text-muted-foreground">{m.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                      {m.phone ? (
                        <a href={`tel:${m.countryCode}${m.phone}`} className="hover:text-foreground">
                          {m.countryCode} {m.phone}
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      {m.reportsToName ? (
                        <span className="flex items-center gap-2">
                          <UserAvatar name={m.reportsToName} src={ws.members.find((x) => x.id === m.reportsTo)?.avatarUrl} className="size-6" />
                          <span className="truncate">{m.reportsToName}</span>
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <RoleBadge role={m.role} customName={m.customRoleName} />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <RowMenu member={m} onPick={open} onEdit={() => setForm({ mode: "edit", member: m })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <MemberFormDialog state={form} customRoles={customRoles} onClose={() => setForm(null)} />
      <MemberActionDialogs
        state={dialog}
        editScope={editScope}
        onClose={() => setDialog(null)}
        onSwitch={(kind) => setDialog((d) => (d ? { kind, member: d.member } : d))}
      />
      <UploadMembersDialog open={uploading} onClose={() => setUploading(false)} />
    </div>
  );
}

function Stat({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: number }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-card px-4 py-3 sm:min-w-48">
      <span className="grid size-9 place-items-center rounded-md bg-accent text-accent-foreground">
        <Icon className="size-4" />
      </span>
      <span>
        <span className="block text-xl leading-tight font-semibold tabular-nums">{value}</span>
        <span className="block text-xs text-muted-foreground">{label}</span>
      </span>
    </div>
  );
}

function NoAccess() {
  return <span className="rounded bg-muted px-1.5 py-0.5 text-[0.65rem] font-medium text-muted-foreground">No task access</span>;
}

function RowMenu({
  member,
  onPick,
  onEdit,
}: {
  member: TeamMember;
  onPick: (kind: MemberDialogKind, m: TeamMember) => void;
  onEdit: () => void;
}) {
  const { canEdit, canDelete, isMe } = member;
  if (!canEdit && !canDelete) return <span className="inline-block size-8" aria-hidden />;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${member.name}`}>
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {canEdit && (
          <>
            <DropdownMenuItem onSelect={onEdit}>
              <Pencil /> Edit
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onPick("reassign", member)}>
              <ArrowRightLeft /> Reassign all tasks
            </DropdownMenuItem>
            {!isMe && (
              <DropdownMenuItem onSelect={() => onPick("password", member)}>
                <KeyRound /> Reset password
              </DropdownMenuItem>
            )}
          </>
        )}
        {canEdit && canDelete && <DropdownMenuSeparator />}
        {canDelete && (
          <>
            <DropdownMenuItem variant="destructive" onSelect={() => onPick("deleteTasks", member)}>
              <ListX /> Delete all tasks
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => onPick("remove", member)}>
              <UserMinus /> Remove member
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

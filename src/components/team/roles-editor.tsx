"use client";

import { Loader2, Lock, Pencil, Plus, ShieldCheck, Trash2, Users } from "lucide-react";
import { Fragment, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  createCustomRoleAction,
  deleteCustomRoleAction,
  saveRoleMatrixAction,
  updateCustomRoleAction,
} from "@/app/(app)/settings/roles/actions";
import { NativeSelect } from "@/components/native-select";
import { SectionHeader, SettingsCard } from "@/components/settings/section-header";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { PERMISSIONS, SCOPE_LABEL, type PermissionDef, type Scope } from "@/lib/permissions";
import { ROLE_LABEL, type Role } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { PermMap, RolesData } from "@/server/roles";

type Value = string | boolean;
/** Unsaved edits per column ("manager", "member" or a custom role id). null = go back to the base role's value. */
type Changes = Record<string, Record<string, Value | null>>;
type Column = { key: string; name: string; sub: string; kind: "admin" | "builtin" | "custom"; base?: "manager" | "member" };

const AREAS = [...new Set(PERMISSIONS.map((p) => p.area))];
const BASES = ["manager", "member"] as const;

export function RolesEditor({ data }: { data: RolesData }) {
  const [changes, setChanges] = useState<Changes>({});
  const [mobileCol, setMobileCol] = useState("manager");
  const [saving, start] = useTransition();
  const [roleDialog, setRoleDialog] = useState<{ mode: "create" } | { mode: "edit"; id: string } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const builtinValue = (role: "manager" | "member", key: string): Value => {
    const c = changes[role]?.[key];
    return c ?? data.builtin[role][key];
  };
  const overridesOf = (id: string): PermMap => {
    const c = data.custom.find((x) => x.id === id);
    const merged: Record<string, Value | null> = { ...(c?.overrides ?? {}), ...(changes[id] ?? {}) };
    return Object.fromEntries(Object.entries(merged).filter((e): e is [string, Value] => e[1] !== null));
  };
  const customValue = (id: string, base: "manager" | "member", key: string): { value: Value; changed: boolean } => {
    const o = overridesOf(id);
    const inherited = builtinValue(base, key);
    if (key in o && o[key] !== inherited) return { value: o[key], changed: true };
    return { value: inherited, changed: false };
  };

  // what would be saved now, and what is saved: compare to know if there is anything to save
  const payload = useMemo(() => {
    const full = (r: "manager" | "member") =>
      Object.fromEntries(PERMISSIONS.map((p) => [p.key, changes[r]?.[p.key] ?? data.builtin[r][p.key]])) as PermMap;
    const manager = full("manager");
    const member = full("member");
    const custom = Object.fromEntries(
      data.custom.map((c) => {
        const base = c.baseRole === "manager" ? manager : member;
        const merged: Record<string, Value | null> = { ...c.overrides, ...(changes[c.id] ?? {}) };
        const o = Object.fromEntries(
          PERMISSIONS.filter((p) => merged[p.key] !== undefined && merged[p.key] !== null && merged[p.key] !== base[p.key]).map((p) => [p.key, merged[p.key] as Value]),
        );
        return [c.id, o];
      }),
    );
    return { manager, member, custom };
  }, [changes, data]);
  const savedPayload = useMemo(
    () => ({
      manager: Object.fromEntries(PERMISSIONS.map((p) => [p.key, data.builtin.manager[p.key]])),
      member: Object.fromEntries(PERMISSIONS.map((p) => [p.key, data.builtin.member[p.key]])),
      custom: Object.fromEntries(
        data.custom.map((c) => [c.id, Object.fromEntries(PERMISSIONS.filter((p) => p.key in c.overrides).map((p) => [p.key, c.overrides[p.key]]))]),
      ),
    }),
    [data],
  );
  const dirty = JSON.stringify(payload) !== JSON.stringify(savedPayload);

  const columns: Column[] = [
    { key: "admin", name: ROLE_LABEL.admin, sub: "Full access", kind: "admin" },
    { key: "manager", name: ROLE_LABEL.manager, sub: "Built-in", kind: "builtin" },
    { key: "member", name: ROLE_LABEL.member, sub: "Built-in", kind: "builtin" },
    ...data.custom.map((c) => ({
      key: c.id,
      name: c.name,
      sub: `Based on ${ROLE_LABEL[c.baseRole as Role]}`,
      kind: "custom" as const,
      base: c.baseRole as "manager" | "member",
    })),
  ];
  const shownMobile = columns.some((c) => c.key === mobileCol) ? mobileCol : "manager";

  const setCell = (col: Column, key: string, v: Value | null) =>
    setChanges((prev) => ({ ...prev, [col.key]: { ...(prev[col.key] ?? {}), [key]: v } }));

  const save = () =>
    start(async () => {
      const res = await saveRoleMatrixAction(payload);
      if (!res.ok) return void toast.error(res.error);
      setChanges({});
      toast.success("Permissions saved", { description: "They apply the next time each person opens a page." });
    });

  const editing = roleDialog?.mode === "edit" ? data.custom.find((c) => c.id === roleDialog.id) ?? null : null;
  const toDelete = deleting ? data.custom.find((c) => c.id === deleting) ?? null : null;

  return (
    <div className="space-y-4 pb-16">
      <SectionHeader
        title="Roles and permissions"
        description="What each role can see and do. Admins always have full access."
        action={
          <div className="flex items-center gap-2">
            {dirty && (
              <Button variant="ghost" size="sm" disabled={saving} onClick={() => setChanges({})}>
                Discard
              </Button>
            )}
            <Button size="sm" disabled={saving || !dirty} onClick={save}>
              {saving && <Loader2 className="animate-spin" />}
              Save changes
            </Button>
          </div>
        }
      />

      <div className="flex items-center gap-2 md:hidden">
        <Label htmlFor="role-col" className="shrink-0">
          Showing
        </Label>
        <NativeSelect id="role-col" value={shownMobile} onChange={(e) => setMobileCol(e.target.value)} className="flex-1">
          {columns.map((c) => (
            <option key={c.key} value={c.key}>
              {c.name}
              {c.kind === "custom" ? " (custom)" : ""}
            </option>
          ))}
        </NativeSelect>
      </div>

      <div className="overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 min-w-32 border-b bg-card md:min-w-44 px-4 py-3 text-left align-bottom text-xs font-medium text-muted-foreground">
                Permission
              </th>
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  className={cn("min-w-44 border-b px-3 py-3 text-left align-bottom", c.key !== shownMobile && "hidden md:table-cell")}
                >
                  <span className="flex items-center gap-1.5 font-medium">
                    {c.kind === "admin" && <Lock className="size-3.5 text-muted-foreground" aria-hidden />}
                    <span className="truncate">{c.name}</span>
                  </span>
                  <span className="block text-xs font-normal text-muted-foreground">{c.sub}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {AREAS.map((area) => (
              <Fragment key={area}>
                <tr>
                  <th
                    scope="colgroup"
                    colSpan={columns.length + 1}
                    className="border-b bg-muted/50 px-4 py-1.5 text-left text-[0.7rem] font-medium tracking-wider text-muted-foreground uppercase"
                  >
                    {area}
                  </th>
                </tr>
                {PERMISSIONS.filter((p) => p.area === area).map((p) => (
                  <tr key={p.key} className="group">
                    <th scope="row" className="sticky left-0 z-10 border-b bg-card px-4 py-2 text-left font-normal group-last:border-b-0">
                      {p.label}
                    </th>
                    {columns.map((c) => (
                      <td key={c.key} className={cn("border-b px-3 py-2 group-last:border-b-0", c.key !== shownMobile && "hidden md:table-cell")}>
                        <Cell
                          def={p}
                          col={c}
                          value={
                            c.kind === "admin"
                              ? data.builtin.admin[p.key]
                              : c.kind === "builtin"
                                ? builtinValue(c.key as "manager" | "member", p.key)
                                : customValue(c.key, c.base!, p.key).value
                          }
                          changed={c.kind === "custom" && customValue(c.key, c.base!, p.key).changed}
                          onChange={(v) => setCell(c, p.key, v)}
                          onInherit={() => setCell(c, p.key, null)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {data.custom.length > 0 && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="size-2 rounded-full bg-chart-2" aria-hidden /> A custom role follows its base role except where it&apos;s marked.
          Click the mark to follow the base role again.
        </p>
      )}

      {/* right padding keeps the buttons clear of the floating "create task" button */}
      {dirty && (
        <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card/95 py-2.5 pr-20 pl-4 shadow-lg backdrop-blur">
          <span className="text-sm">You have unsaved permission changes.</span>
          <span className="flex gap-2">
            <Button variant="ghost" size="sm" disabled={saving} onClick={() => setChanges({})}>
              Discard
            </Button>
            <Button size="sm" disabled={saving} onClick={save}>
              {saving && <Loader2 className="animate-spin" />}
              Save changes
            </Button>
          </span>
        </div>
      )}

      <SettingsCard
        title="Custom roles"
        id="custom-roles"
        description="Start from Manager or Team member and change only what's different. Assign them on the My Team page."
        action={
          <Button size="sm" variant="outline" onClick={() => setRoleDialog({ mode: "create" })}>
            <Plus /> New role
          </Button>
        }
      >
        {data.custom.length === 0 ? (
          <div className="grid place-items-center rounded-lg border border-dashed py-8 text-center">
            <ShieldCheck className="size-7 text-muted-foreground" />
            <p className="mt-2 text-sm text-muted-foreground">No custom roles yet.</p>
          </div>
        ) : (
          <ul className="divide-y">
            {data.custom.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{c.name}</div>
                  <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                    <span>Based on {ROLE_LABEL[c.baseRole as Role]}</span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="size-3" /> {c.members} {c.members === 1 ? "member" : "members"}
                    </span>
                    <span>
                      {Object.keys(c.overrides).length} change{Object.keys(c.overrides).length === 1 ? "" : "s"}
                    </span>
                  </div>
                </div>
                <div className="flex gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setRoleDialog({ mode: "edit", id: c.id })}>
                    <Pencil /> Rename
                  </Button>
                  <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setDeleting(c.id)}>
                    <Trash2 /> Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </SettingsCard>

      <RoleDialog state={roleDialog} editing={editing} onClose={() => setRoleDialog(null)} />
      <DeleteRoleDialog role={toDelete} onClose={() => setDeleting(null)} />
    </div>
  );
}

function Cell({
  def,
  col,
  value,
  changed,
  onChange,
  onInherit,
}: {
  def: PermissionDef;
  col: Column;
  value: Value;
  changed: boolean;
  onChange: (v: Value) => void;
  onInherit: () => void;
}) {
  const label = `${col.name}: ${def.area} – ${def.label}`;
  if (col.kind === "admin")
    return def.type === "bool" ? (
      <span className="text-xs text-muted-foreground" aria-label={`${label}: allowed`}>
        <ShieldCheck className="inline size-4 text-primary" /> <span className="sr-only">Allowed</span>
      </span>
    ) : (
      <span className="text-xs text-muted-foreground">{SCOPE_LABEL[value as Scope] ?? String(value)}</span>
    );
  const mark = changed && (
    <button
      type="button"
      onClick={onInherit}
      title={`Changed from ${col.base === "manager" ? ROLE_LABEL.manager : ROLE_LABEL.member}. Click to follow it again.`}
      aria-label={`${label}: follow ${col.base === "manager" ? ROLE_LABEL.manager : ROLE_LABEL.member} again`}
      className="grid size-5 shrink-0 place-items-center rounded-full hover:bg-muted"
    >
      <span className="size-2 rounded-full bg-chart-2" />
    </button>
  );
  if (def.type === "bool")
    return (
      <span className="flex items-center gap-1.5">
        <Switch size="sm" checked={value === true} onCheckedChange={onChange} aria-label={label} />
        {mark}
      </span>
    );
  return (
    <span className="flex items-center gap-1">
      <NativeSelect aria-label={label} value={String(value)} onChange={(e) => onChange(e.target.value)} className="w-full min-w-40">
        {def.options.map((o) => (
          <option key={o} value={o}>
            {SCOPE_LABEL[o]}
          </option>
        ))}
      </NativeSelect>
      {mark}
    </span>
  );
}

function RoleDialog({
  state,
  editing,
  onClose,
}: {
  state: { mode: "create" } | { mode: "edit"; id: string } | null;
  editing: RolesData["custom"][number] | null;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [base, setBase] = useState<"manager" | "member">("member");
  const [pending, start] = useTransition();
  const [shown, setShown] = useState(state);
  if (shown !== state) {
    setShown(state);
    setName(editing?.name ?? "");
    setBase((editing?.baseRole as "manager" | "member") ?? "member");
  }
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const res = editing ? await updateCustomRoleAction(editing.id, { name, baseRole: base }) : await createCustomRoleAction({ name, baseRole: base });
      if (!res.ok) return void toast.error(res.error);
      toast.success(editing ? "Role saved" : `${name.trim()} created`, {
        description: editing ? undefined : "Adjust its permissions in the table above.",
      });
      onClose();
    });
  };
  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${editing.name}` : "New custom role"}</DialogTitle>
          <DialogDescription>
            {editing ? "Rename it or change the role it is based on." : "It starts with the same permissions as the role it's based on."}
          </DialogDescription>
        </DialogHeader>
        <form id="role-form" onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="r-name">Name *</Label>
            <Input id="r-name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={40} placeholder="e.g. Supervisor" autoFocus />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="r-base">Based on</Label>
            <NativeSelect id="r-base" value={base} onChange={(e) => setBase(e.target.value as "manager" | "member")}>
              {BASES.map((b) => (
                <option key={b} value={b}>
                  {ROLE_LABEL[b]}
                </option>
              ))}
            </NativeSelect>
            {editing && editing.baseRole !== base && editing.members > 0 && (
              <p className="text-xs text-muted-foreground">
                Its {editing.members} {editing.members === 1 ? "member" : "members"} will count as {ROLE_LABEL[base]} for anything not changed in the table.
              </p>
            )}
          </div>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="role-form" disabled={pending}>
            {pending && <Loader2 className="animate-spin" />}
            {editing ? "Save" : "Create role"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteRoleDialog({ role, onClose }: { role: RolesData["custom"][number] | null; onClose: () => void }) {
  const [pending, start] = useTransition();
  const confirm = () => {
    if (!role) return;
    start(async () => {
      const res = await deleteCustomRoleAction(role.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(`${role.name} deleted`, {
        description: res.data.moved ? `${res.data.moved} ${res.data.moved === 1 ? "person is" : "people are"} now ${ROLE_LABEL[res.data.baseRole]}.` : undefined,
      });
      onClose();
    });
  };
  return (
    <Dialog open={!!role} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete {role?.name}?</DialogTitle>
          <DialogDescription>
            {role?.members
              ? `${role.members} ${role.members === 1 ? "person has" : "people have"} this role. They'll go back to ${ROLE_LABEL[role.baseRole as Role]} with its permissions.`
              : "No one has this role, so nothing else changes."}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" onClick={confirm} disabled={pending}>
            {pending && <Loader2 className="animate-spin" />}
            Delete role
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

"use client";

import { Loader2 } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { createMemberAction, updateMemberAction } from "@/app/(app)/team/actions";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useWorkspace } from "@/components/workspace-context";
import { ROLE_LABEL, ROLES } from "@/lib/types";
import { PasswordInput } from "./password-input";
import { descendantsOf, type CustomRoleOption, type TeamMember } from "./types";

export type MemberFormMode = { mode: "create" } | { mode: "edit"; member: TeamMember };

type Values = {
  firstName: string;
  lastName: string;
  email: string;
  countryCode: string;
  phone: string;
  roleKey: string;
  reportsTo: string;
  taskAccess: boolean;
  password: string;
};

const EMPTY: Values = {
  firstName: "",
  lastName: "",
  email: "",
  countryCode: "+91",
  phone: "",
  roleKey: "member",
  reportsTo: "",
  taskAccess: true,
  password: "",
};

export function MemberFormDialog({
  state,
  customRoles,
  onClose,
}: {
  state: MemberFormMode | null;
  customRoles: CustomRoleOption[];
  onClose: () => void;
}) {
  const ws = useWorkspace();
  const [v, setV] = useState<Values>(EMPTY);
  const [pending, start] = useTransition();
  const editing = state?.mode === "edit" ? state.member : null;

  // load the form whenever the dialog opens for someone (adjusting state during render, not in an effect)
  const [shown, setShown] = useState<MemberFormMode | null>(null);
  if (state !== shown) {
    setShown(state);
    if (state?.mode === "create") setV({ ...EMPTY, reportsTo: ws.me.role === "admin" ? "" : ws.me.id });
    else if (state?.mode === "edit") {
      const m = state.member;
      setV({
        firstName: m.firstName,
        lastName: m.lastName,
        email: m.email,
        countryCode: m.countryCode || "+91",
        phone: m.phone ?? "",
        roleKey: m.customRoleId ?? m.role,
        reportsTo: m.reportsTo ?? "",
        taskAccess: m.taskAccess,
        password: "",
      });
    }
  }

  const set = <K extends keyof Values>(k: K, val: Values[K]) => setV((p) => ({ ...p, [k]: val }));

  // a person can't report to themselves or to anyone below them
  const managerOptions = useMemo(() => {
    const blocked = editing ? descendantsOf(ws.members, editing.id).add(editing.id) : new Set<string>();
    return ws.members.filter((m) => !blocked.has(m.id));
  }, [ws.members, editing]);

  const isAdmin = ws.me.role === "admin";
  const ownRoleLocked = !!editing?.isMe && !isAdmin;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!state) return;
    const fields = {
      firstName: v.firstName,
      lastName: v.lastName,
      email: v.email,
      countryCode: v.countryCode,
      phone: v.phone,
      roleKey: v.roleKey,
      reportsTo: v.reportsTo || null,
      taskAccess: v.taskAccess,
    };
    start(async () => {
      if (state.mode === "create") {
        const res = await createMemberAction({ ...fields, password: v.password });
        if (!res.ok) return void toast.error(res.error);
        toast.success(res.data.restored ? `${v.firstName} is back on the team` : `${v.firstName} added`, {
          description: "Share their email and password with them so they can sign in.",
        });
      } else {
        const res = await updateMemberAction(state.member.id, fields);
        if (!res.ok) return void toast.error(res.error);
        toast.success(`${v.firstName}'s details saved`);
      }
      onClose();
    });
  };

  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${editing.name}` : "Add a member"}</DialogTitle>
          <DialogDescription>
            {editing ? "Change their details, role or reporting manager." : "They sign in with this email and the password you set."}
          </DialogDescription>
        </DialogHeader>
        <form id="member-form" onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="m-first">First name *</Label>
              <Input id="m-first" value={v.firstName} onChange={(e) => set("firstName", e.target.value)} required maxLength={60} autoFocus />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="m-last">Last name</Label>
              <Input id="m-last" value={v.lastName} onChange={(e) => set("lastName", e.target.value)} maxLength={60} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="m-email">Email *</Label>
            <Input id="m-email" type="email" value={v.email} onChange={(e) => set("email", e.target.value)} required maxLength={200} autoComplete="off" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="m-phone">Mobile</Label>
            <div className="flex gap-2">
              <Input
                aria-label="Country code"
                value={v.countryCode}
                onChange={(e) => set("countryCode", e.target.value)}
                className="w-20"
                maxLength={5}
                placeholder="+91"
                inputMode="tel"
              />
              <Input id="m-phone" type="tel" inputMode="tel" value={v.phone} onChange={(e) => set("phone", e.target.value)} maxLength={20} placeholder="Phone number" />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="m-role">Role *</Label>
              <NativeSelect id="m-role" value={v.roleKey} onChange={(e) => set("roleKey", e.target.value)} disabled={ownRoleLocked}>
                {ROLES.filter((r) => r !== "admin" || isAdmin || v.roleKey === "admin").map((r) => (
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
              {ownRoleLocked && <p className="text-xs text-muted-foreground">You can&apos;t change your own role.</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="m-manager">Reporting manager</Label>
              <NativeSelect id="m-manager" value={v.reportsTo} onChange={(e) => set("reportsTo", e.target.value)}>
                <option value="">No one</option>
                {managerOptions.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id === ws.me.id ? `${m.name} (me)` : m.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
          {!editing && (
            <div className="space-y-1.5">
              <Label htmlFor="m-password">Password *</Label>
              <PasswordInput id="m-password" value={v.password} onChange={(x) => set("password", x)} canGenerate />
              <p className="text-xs text-muted-foreground">At least 8 characters. They can change it later from their profile.</p>
            </div>
          )}
          <label className="flex items-start justify-between gap-4 rounded-lg border px-3 py-2.5">
            <span>
              <span className="block text-sm font-medium">Task access</span>
              <span className="block text-xs text-muted-foreground">Can be assigned tasks and work on them.</span>
            </span>
            <Switch checked={v.taskAccess} onCheckedChange={(c) => set("taskAccess", c)} aria-label="Task access" className="mt-0.5" />
          </label>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="member-form" disabled={pending}>
            {pending && <Loader2 className="animate-spin" />}
            {editing ? "Save changes" : "Add member"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

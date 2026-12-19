"use client";

import { createContext, useContext } from "react";
import type { ReminderInput, Role } from "@/lib/types";

export type WsMember = {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: Role;
  reportsTo: string | null;
  taskAccess: boolean;
};

export type WorkspaceData = {
  appName: string;
  me: { id: string; name: string; email: string; role: Role; avatarUrl: string | null };
  workspace: { id: string; name: string; timezone: string };
  members: WsMember[];
  categories: { id: string; name: string; color: string }[];
  tags: { id: string; name: string; color: string }[];
  groups: { id: string; name: string }[];
  perms: Record<string, string | boolean>;
  settings: {
    remarksRequired: boolean;
    attachmentRequired: boolean;
    imageRequired: boolean;
    defaultReminders: ReminderInput[];
    whatsappEnabled: boolean;
  };
};

const Ctx = createContext<WorkspaceData | null>(null);

export function WorkspaceProvider({ value, children }: { value: WorkspaceData; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWorkspace(): WorkspaceData {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWorkspace must be used inside <WorkspaceProvider>");
  return v;
}

export function usePerm(key: string): boolean {
  return useWorkspace().perms[key] === true;
}

export function useMemberMap() {
  const { members } = useWorkspace();
  return new Map(members.map((m) => [m.id, m]));
}

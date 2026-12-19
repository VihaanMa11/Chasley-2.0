import "server-only";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { customRoles, memberships, users, workspaces } from "@/db/schema";
import { getSessionUserId } from "./auth/session";
import { resolvePermissions } from "./permissions";
import { resolveSettings } from "./settings";
import type { Actor } from "@/server/actor";

export type Current = Actor & {
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    avatarUrl: string | null;
    phone: string | null;
  };
  workspace: typeof workspaces.$inferSelect;
  membership: typeof memberships.$inferSelect;
};

export async function teamIdsOf(workspaceId: string, userId: string): Promise<string[]> {
  const rows = await db.execute<{ user_id: string }>(sql`
    with recursive team as (
      select user_id from memberships
       where workspace_id = ${workspaceId} and reports_to = ${userId} and deleted_at is null
      union
      select m.user_id from memberships m join team t on m.reports_to = t.user_id
       where m.workspace_id = ${workspaceId} and m.deleted_at is null
    )
    select user_id from team where user_id <> ${userId}`);
  return rows.map((r) => r.user_id);
}

/** The signed-in user with their workspace, role and permissions; null when signed out. */
export const getCurrent = cache(async (): Promise<Current | null> => {
  const userId = await getSessionUserId();
  if (!userId) return null;
  const [row] = await db
    .select({ user: users, membership: memberships, workspace: workspaces, custom: customRoles })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .leftJoin(customRoles, eq(customRoles.id, memberships.customRoleId))
    .where(and(eq(memberships.userId, userId), isNull(memberships.deletedAt), eq(memberships.status, "active")))
    .orderBy(asc(memberships.createdAt))
    .limit(1);
  if (!row) return null;
  const settings = resolveSettings(row.workspace.settings);
  const role = row.membership.role;
  const perms = resolvePermissions(role, settings, row.custom?.permissions);
  const teamIds = await teamIdsOf(row.workspace.id, userId);
  return {
    userId,
    workspaceId: row.workspace.id,
    role,
    perms,
    teamIds,
    settings,
    timezone: row.workspace.timezone,
    user: {
      id: row.user.id,
      email: row.user.email,
      firstName: row.user.firstName,
      lastName: row.user.lastName,
      avatarUrl: row.user.avatarUrl,
      phone: row.user.phone,
    },
    workspace: row.workspace,
    membership: row.membership,
  };
});

export async function requireCurrent(): Promise<Current> {
  const cur = await getCurrent();
  if (!cur) redirect("/login");
  return cur;
}

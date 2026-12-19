import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { customRoles, memberships, workspaces } from "@/db/schema";
import { resolvePermissions } from "@/lib/permissions";
import { resolveSettings } from "@/lib/settings";
import type { Actor } from "./actor";
import type { Q } from "./notify";

/** Everyone reporting to `userId`, directly or not (same query as getCurrent()). */
export async function teamIdsFor(q: Q, workspaceId: string, userId: string): Promise<string[]> {
  const rows = await q.execute<{ user_id: string }>(sql`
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

/**
 * The Actor a signed-in user would get from getCurrent(), built from the database alone,
 * for the worker and the public API (no cookies, no Next.js). null when the user is not an
 * active member of the workspace.
 */
export async function actorForUser(workspaceId: string, userId: string, q: Q = db): Promise<Actor | null> {
  const [row] = await q
    .select({ membership: memberships, workspace: workspaces, custom: customRoles })
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .leftJoin(customRoles, eq(customRoles.id, memberships.customRoleId))
    .where(
      and(
        eq(memberships.workspaceId, workspaceId),
        eq(memberships.userId, userId),
        isNull(memberships.deletedAt),
        eq(memberships.status, "active"),
      ),
    )
    .limit(1);
  if (!row) return null;
  const settings = resolveSettings(row.workspace.settings);
  const role = row.membership.role;
  return {
    userId,
    workspaceId,
    role,
    perms: resolvePermissions(role, settings, row.custom?.permissions),
    teamIds: await teamIdsFor(q, workspaceId, userId),
    settings,
    timezone: row.workspace.timezone,
  };
}

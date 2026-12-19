import type { Metadata } from "next";
import { TeamView } from "@/components/team/team-view";
import { requireCurrent } from "@/lib/current";
import { can, scopeOf } from "@/lib/permissions";
import {
  canExportMembers,
  canManageMember,
  listCustomRoleOptions,
  listMembers,
  memberCounts,
  parseMemberFilters,
} from "@/server/team";

export const metadata: Metadata = { title: "My Team" };

export default async function TeamPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const cur = await requireCurrent();
  const filters = parseMemberFilters(await searchParams);
  const [rows, counts, roles] = await Promise.all([
    listMembers(cur, filters),
    memberCounts(cur.workspaceId),
    listCustomRoleOptions(cur.workspaceId),
  ]);
  const members = rows.map((r) => {
    const target = { id: r.id, role: r.role };
    return {
      ...r,
      lastLoginAt: r.lastLoginAt?.toISOString() ?? null,
      canEdit: canManageMember(cur, "team.edit", target),
      canDelete: canManageMember(cur, "team.delete", target) && r.id !== cur.userId,
      isMe: r.id === cur.userId,
    };
  });

  return (
    <TeamView
      members={members}
      counts={counts}
      filters={filters}
      customRoles={roles}
      canAdd={can(cur, "team.add")}
      canExport={canExportMembers(cur)}
      editScope={scopeOf(cur, "team.edit")}
      teamOnly={scopeOf(cur, "team.view") !== "all"}
    />
  );
}

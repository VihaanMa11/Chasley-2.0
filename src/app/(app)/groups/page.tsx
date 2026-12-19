import type { Metadata } from "next";
import { GroupsView } from "@/components/groups/groups-view";
import { requireCurrent } from "@/lib/current";
import { can } from "@/lib/permissions";
import { listGroups, listGroupTasks } from "@/server/groups";
import { STATUS_TABS, type StatusTab } from "@/server/tasks";

export const metadata: Metadata = { title: "Groups" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function GroupsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const cur = await requireCurrent();
  const sp = await searchParams;
  const groupId = /^[0-9a-f-]{36}$/i.test(one(sp.group)) ? one(sp.group) : null;
  const status: StatusTab = (STATUS_TABS as readonly string[]).includes(one(sp.status)) ? (one(sp.status) as StatusTab) : "all";
  const q = one(sp.q).slice(0, 200);

  const groups = await listGroups(cur);
  const selected = groupId ? (groups.find((g) => g.id === groupId) ?? null) : null;
  const data = selected ? await listGroupTasks(cur, selected.id, { status, q }) : null;

  return (
    <GroupsView
      groups={groups}
      selectedId={groupId}
      selected={selected}
      rows={data?.rows ?? []}
      counts={data?.counts ?? { overdue: 0, pending: 0, in_progress: 0, completed: 0, total: 0 }}
      status={status}
      q={q}
      canCreate={can(cur, "customize.group")}
      canBulkDelete={can(cur, "customize.bulk_delete")}
    />
  );
}

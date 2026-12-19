import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RolesEditor } from "@/components/team/roles-editor";
import { requireCurrent } from "@/lib/current";
import { can } from "@/lib/permissions";
import { loadRoles } from "@/server/roles";

export const metadata: Metadata = { title: "Roles and permissions" };

export default async function RolesPage() {
  const cur = await requireCurrent();
  if (!can(cur, "customize.settings")) notFound();
  return <RolesEditor data={await loadRoles(cur)} />;
}

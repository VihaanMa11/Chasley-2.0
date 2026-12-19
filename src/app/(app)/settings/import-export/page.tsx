import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ImportExport } from "@/components/settings/import-export";
import { SECTION_ACCESS } from "@/components/settings/sections";
import { requireCurrent } from "@/lib/current";
import { can, scopeOf } from "@/lib/permissions";
import { todayIn } from "@/lib/time";
import { IMPORT_FIELDS, MAX_IMPORT_ROWS } from "@/server/import-export";

export const metadata: Metadata = { title: "Import & export" };

export default async function ImportExportPage() {
  const cur = await requireCurrent();
  if (!SECTION_ACCESS["import-export"](cur.perms)) notFound();
  return (
    <ImportExport
      exportScope={scopeOf(cur, "task.export")}
      canSeeAll={scopeOf(cur, "task.view_all") !== "none"}
      canImport={can(cur, "task.import") && can(cur, "task.create")}
      canCreateLists={can(cur, "customize.category")}
      today={todayIn(cur.timezone)}
      fields={IMPORT_FIELDS}
      maxRows={MAX_IMPORT_ROWS}
    />
  );
}

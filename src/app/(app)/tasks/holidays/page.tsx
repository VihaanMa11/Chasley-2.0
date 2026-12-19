import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { holidays } from "@/db/schema";
import { HolidaysManager } from "@/components/settings/holidays-manager";
import { requireCurrent } from "@/lib/current";
import { can } from "@/lib/permissions";
import { todayIn } from "@/lib/time";

export const metadata: Metadata = { title: "Holidays" };

export default async function HolidaysPage() {
  const cur = await requireCurrent();
  const rows = await db
    .select({ id: holidays.id, name: holidays.name, date: holidays.date })
    .from(holidays)
    .where(eq(holidays.workspaceId, cur.workspaceId))
    .orderBy(asc(holidays.date));
  return (
    <HolidaysManager
      holidays={rows}
      canEdit={can(cur, "customize.settings")}
      today={todayIn(cur.timezone)}
      weeklyOffs={cur.workspace.weeklyOffs}
    />
  );
}

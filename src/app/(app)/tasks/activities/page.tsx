import type { Metadata } from "next";
import { ActivitiesView } from "@/components/activities/activities-view";
import { requireCurrent } from "@/lib/current";
import { RANGE_PRESETS, type RangePreset } from "@/lib/time";
import { ACTIVITY_PAGE_SIZE, activityCountsByPerson, listActivities, type ActivityFilters } from "@/server/activities";

export const metadata: Metadata = { title: "Activities" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const isId = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

export default async function ActivitiesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const cur = await requireCurrent();
  const sp = await searchParams;
  const range = (RANGE_PRESETS as readonly string[]).includes(one(sp.range)) ? (one(sp.range) as RangePreset) : "all";
  const filters: ActivityFilters = {
    range,
    from: isDate(one(sp.from)) ? one(sp.from) : undefined,
    to: isDate(one(sp.to)) ? one(sp.to) : undefined,
    authorId: isId(one(sp.by)) ? one(sp.by) : undefined,
    q: one(sp.q).slice(0, 200),
  };
  const page = Math.min(10_000, Math.max(1, Number.parseInt(one(sp.page), 10) || 1));
  const [{ rows, total }, people] = await Promise.all([listActivities(cur, filters, page), activityCountsByPerson(cur, filters)]);
  return <ActivitiesView rows={rows} total={total} page={page} pageSize={ACTIVITY_PAGE_SIZE} people={people} filters={filters} />;
}

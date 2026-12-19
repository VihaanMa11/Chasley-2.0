import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { savedFilters } from "@/db/schema";
import { TaskBoard } from "@/components/tasks/task-board";
import { requireCurrent } from "@/lib/current";
import { scopeOf } from "@/lib/permissions";
import { parseTaskQuery } from "@/lib/task-query";
import { rangeFor } from "@/lib/time";
import { listTasks, TASK_VIEWS, type TaskView } from "@/server/tasks";

const TITLES: Record<TaskView, { title: string; blurb: string }> = {
  my: { title: "My Tasks", blurb: "Tasks assigned to you" },
  delegated: { title: "Delegated Tasks", blurb: "Tasks you assigned to others" },
  subscribed: { title: "In Loop", blurb: "Tasks you're kept updated on" },
  all: { title: "All Tasks", blurb: "Every task you can see in the workspace" },
  deleted: { title: "Deleted Tasks", blurb: "Restore tasks deleted by mistake" },
};

export async function generateMetadata({ params }: PageProps<"/tasks/[view]">): Promise<Metadata> {
  const { view } = await params;
  return { title: TITLES[view as TaskView]?.title ?? "Tasks" };
}

export default async function TasksPage({ params, searchParams }: PageProps<"/tasks/[view]">) {
  const { view } = await params;
  if (!(TASK_VIEWS as readonly string[]).includes(view)) notFound();
  const v = view as TaskView;
  const cur = await requireCurrent();
  if (v === "all" && scopeOf(cur, "task.view_all") === "none") notFound();

  const query = parseTaskQuery(await searchParams);
  // The calendar shows a whole period around its anchor date, whatever the range filter says.
  const filters =
    query.layout === "calendar"
      ? { ...query, range: "custom" as const, ...calendarWindow(query.date, cur.timezone) }
      : query;
  const { rows, counts } = await listTasks(cur, v, { ...filters, status: query.layout === "kanban" && query.groupBy === "status" ? "all" : query.status }, query.layout === "calendar" ? 1500 : query.limit);
  const saved = await db
    .select({ id: savedFilters.id, name: savedFilters.name, query: savedFilters.query })
    .from(savedFilters)
    .where(and(eq(savedFilters.userId, cur.userId), eq(savedFilters.page, `tasks/${v}`)))
    .orderBy(asc(savedFilters.name));

  return (
    <TaskBoard
      view={v}
      title={TITLES[v].title}
      blurb={TITLES[v].blurb}
      rows={rows}
      counts={counts}
      query={query}
      savedFilters={saved}
      canExport={scopeOf(cur, "task.export") !== "none" && v !== "deleted"}
      canBulkDelete={cur.perms["customize.bulk_delete"] === true}
      today={rangeFor("today", cur.timezone).from!.toISOString()}
    />
  );
}

function calendarWindow(anchor: string | undefined, tz: string) {
  const base = anchor ? new Date(`${anchor}T12:00:00Z`) : new Date();
  const from = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - 1, 20));
  const to = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 10));
  void tz;
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

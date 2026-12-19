import { and, isNull } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { tasks } from "@/db/schema";
import { createTasks, filterConds, findTaskIdBySeq, statusCond, visibilityCond, type TaskInput } from "@/server/tasks";
import { ApiError, json, readJson, withApi } from "../_lib/http";
import { createTaskSchema, defaultDueDate, listQuerySchema } from "../_lib/schemas";
import {
  categoryIdFor,
  memberIdsByEmail,
  selectTasks,
  selectTasksById,
  tagIdsFor,
  taskJson,
} from "../_lib/tasks";

/** GET /api/v1/tasks — tasks the key's owner can see, oldest due first. */
export async function GET(req: NextRequest) {
  return withApi(req, async ({ actor }) => {
    const q = listQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    const assigneeIds = q.assignee
      ? await memberIdsByEmail(actor, [q.assignee], { field: "assignee", activeOnly: false })
      : undefined;
    const where = and(
      ...filterConds(actor, {
        assigneeIds,
        range: q.dueFrom || q.dueTo ? "custom" : undefined,
        from: q.dueFrom,
        to: q.dueTo,
      }),
      visibilityCond(actor),
      isNull(tasks.deletedAt),
      q.status ? statusCond(q.status) : undefined,
    );
    const { rows, total } = await selectTasks(where, { limit: q.limit, offset: q.offset });
    const now = new Date();
    return Response.json({
      data: rows.map((r) => taskJson(r, now)),
      pagination: { limit: q.limit, offset: q.offset, total },
    });
  });
}

/** POST /api/v1/tasks — create a task (one per assignee), like the create form. */
export async function POST(req: NextRequest) {
  return withApi(req, async ({ actor }) => {
    const body = createTaskSchema.parse(await readJson(req));
    const assigneeIds = await memberIdsByEmail(actor, body.assignees, { field: "assignees", activeOnly: true });
    const watcherIds = await memberIdsByEmail(actor, body.watchers, { field: "watchers", activeOnly: true });
    let parentTaskId: string | null = null;
    if (body.parent) {
      parentTaskId = await findTaskIdBySeq(actor, body.parent);
      if (!parentTaskId)
        throw new ApiError(422, "invalid", `There is no task T-${body.parent}.`, [{ field: "parent", message: "Unknown task" }]);
    }
    const input: TaskInput = {
      title: body.title,
      description: body.description ?? null,
      assigneeIds,
      dueDate: body.dueDate ?? defaultDueDate(actor.timezone),
      dueTime: body.dueTime,
      priority: body.priority,
      categoryId: body.category ? await categoryIdFor(actor, body.category) : null,
      watcherIds,
      tagIds: await tagIdsFor(actor, body.tags),
      checklist: body.checklist,
      reminders: body.reminders ?? actor.settings.defaultReminders,
      repeat: body.repeat ?? null,
      endDate: body.repeat ? (body.endDate ?? null) : null,
      groupId: body.groupId ?? null,
      parentTaskId,
      attachments: body.links.map((l) => ({ kind: "link" as const, name: l.name, url: l.url })),
    };
    const created = await createTasks(actor, input);
    const rows = await selectTasksById(actor, created.map((t) => t.id));
    const now = new Date();
    const order = new Map(created.map((t, i) => [t.id, i]));
    rows.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    return json(rows.map((r) => taskJson(r, now)), 201);
  });
}

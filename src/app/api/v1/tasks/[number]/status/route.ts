import type { NextRequest } from "next/server";
import { db } from "@/db";
import { canViewTask, changeStatus } from "@/server/tasks";
import { ApiError, json, readJson, withApi } from "../../../_lib/http";
import { statusBodySchema } from "../../../_lib/schemas";
import { selectTasksById, taskByNumber, taskJson } from "../../../_lib/tasks";

/** POST /api/v1/tasks/{number}/status — { status, comment? } */
export async function POST(req: NextRequest, { params }: { params: Promise<{ number: string }> }) {
  return withApi(req, async ({ actor }) => {
    const body = statusBodySchema.parse(await readJson(req));
    const t = await taskByNumber(actor, (await params).number);
    if (!(await canViewTask(db, actor, t))) throw new ApiError(404, "not_found", "Task not found.");
    await changeStatus(actor, t.id, body.status, { comment: body.comment ?? null });
    const [row] = await selectTasksById(actor, [t.id]);
    return json(taskJson(row));
  });
}

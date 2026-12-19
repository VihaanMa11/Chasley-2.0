import type { NextRequest } from "next/server";
import { db } from "@/db";
import { addComment, canViewTask } from "@/server/tasks";
import { ApiError, json, readJson, withApi } from "../../../_lib/http";
import { commentBodySchema } from "../../../_lib/schemas";
import { taskByNumber } from "../../../_lib/tasks";

/** POST /api/v1/tasks/{number}/comments — { comment } */
export async function POST(req: NextRequest, { params }: { params: Promise<{ number: string }> }) {
  return withApi(req, async ({ actor }) => {
    const body = commentBodySchema.parse(await readJson(req));
    const t = await taskByNumber(actor, (await params).number);
    if (!(await canViewTask(db, actor, t))) throw new ApiError(404, "not_found", "Task not found.");
    const u = await addComment(actor, t.id, { comment: body.comment });
    return json(
      {
        id: u.id,
        task: `T-${t.seqNo}`,
        comment: u.comment,
        authorId: u.authorId,
        createdAt: u.createdAt.toISOString(),
      },
      201,
    );
  });
}

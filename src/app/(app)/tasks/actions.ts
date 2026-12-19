"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { run } from "@/lib/action";
import { requireCurrent } from "@/lib/current";
import { statusSchema, taskInputSchema, taskPatchSchema, updateExtrasSchema } from "@/lib/validation";
import {
  addChecklistItems,
  addComment,
  changeStatus,
  createTasks,
  findTaskIdBySeq,
  getTaskDetail,
  removeChecklistItem,
  restoreTasks,
  setChecklistItem,
  softDeleteTasks,
  stopSeries,
  updateTask,
} from "@/server/tasks";
import { ActionError } from "@/server/actor";

const id = z.uuid();
const done = () => revalidatePath("/", "layout");

export async function createTaskAction(input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    const data = taskInputSchema.parse(input);
    const created = await createTasks(cur, data);
    done();
    return created.map((t) => t.seqNo);
  });
}

export async function updateTaskAction(taskId: string, patch: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await updateTask(cur, id.parse(taskId), taskPatchSchema.parse(patch));
    done();
    return null;
  });
}

export async function changeStatusAction(taskId: string, to: string, extras: unknown = {}) {
  return run(async () => {
    const cur = await requireCurrent();
    await changeStatus(cur, id.parse(taskId), statusSchema.parse(to), updateExtrasSchema.parse(extras));
    done();
    return null;
  });
}

export async function addCommentAction(taskId: string, extras: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await addComment(cur, id.parse(taskId), updateExtrasSchema.parse(extras));
    done();
    return null;
  });
}

export async function deleteTasksAction(ids: string[], stopRepeating = false) {
  return run(async () => {
    const cur = await requireCurrent();
    const n = await softDeleteTasks(cur, z.array(id).min(1).max(500).parse(ids), { stopRepeating });
    done();
    return n;
  });
}

export async function restoreTasksAction(ids: string[]) {
  return run(async () => {
    const cur = await requireCurrent();
    const n = await restoreTasks(cur, z.array(id).min(1).max(500).parse(ids));
    done();
    return n;
  });
}

export async function stopSeriesAction(taskId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    await stopSeries(cur, id.parse(taskId));
    done();
    return null;
  });
}

export async function setChecklistItemAction(itemId: string, value: boolean) {
  return run(async () => {
    const cur = await requireCurrent();
    await setChecklistItem(cur, id.parse(itemId), value);
    done();
    return null;
  });
}

export async function addChecklistItemsAction(taskId: string, texts: string[]) {
  return run(async () => {
    const cur = await requireCurrent();
    await addChecklistItems(cur, id.parse(taskId), z.array(z.string().max(500)).max(50).parse(texts));
    done();
    return null;
  });
}

export async function removeChecklistItemAction(itemId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    await removeChecklistItem(cur, id.parse(itemId));
    done();
    return null;
  });
}

/** Detail for the task drawer, by task number (T-123) or id. */
export async function getTaskDetailAction(ref: string) {
  return run(async () => {
    const cur = await requireCurrent();
    const seq = Number(ref.replace(/^t-?/i, ""));
    const taskId = Number.isInteger(seq) && seq > 0 ? await findTaskIdBySeq(cur, seq) : id.safeParse(ref).success ? ref : null;
    if (!taskId) throw new ActionError("Task not found.", "not_found");
    return getTaskDetail(cur, taskId);
  });
}

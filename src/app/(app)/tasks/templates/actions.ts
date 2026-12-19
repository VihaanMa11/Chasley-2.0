"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { run } from "@/lib/action";
import { requireCurrent } from "@/lib/current";
import { PRIORITIES } from "@/lib/types";
import { repeatRuleSchema } from "@/lib/validation";
import { createTemplate, createTemplateFromTask, deleteTemplate, updateTemplate } from "@/server/templates";

const templateSchema = z.object({
  title: z.string().trim().min(1, "Give the template a title").max(300),
  description: z.string().max(10_000).nullish(),
  priority: z.enum(PRIORITIES),
  categoryId: z.uuid().nullish(),
  checklist: z.array(z.string().max(500)).max(100),
  repeat: repeatRuleSchema.nullish(),
});
const id = z.uuid();
const done = () => revalidatePath("/tasks/templates");

export async function createTemplateAction(input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await createTemplate(cur, templateSchema.parse(input));
    done();
    return null;
  });
}

export async function updateTemplateAction(templateId: string, input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await updateTemplate(cur, id.parse(templateId), templateSchema.parse(input));
    done();
    return null;
  });
}

export async function deleteTemplateAction(templateId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    await deleteTemplate(cur, id.parse(templateId));
    done();
    return null;
  });
}

/**
 * "Save as template" for an existing task (task id, not T-number). Needs template.create and
 * the right to see the task. Returns the new template's id.
 */
export async function createTemplateFromTaskAction(taskId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    const templateId = await createTemplateFromTask(cur, id.parse(taskId));
    done();
    return templateId;
  });
}

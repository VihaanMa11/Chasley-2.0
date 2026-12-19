"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { run } from "@/lib/action";
import { requireCurrent } from "@/lib/current";
import { createIdea, deleteIdea, updateIdea } from "@/server/ideas";

const ideaSchema = z.object({
  title: z.string().trim().min(1, "Give the idea a title").max(200),
  description: z.string().trim().max(5000).nullish(),
  category: z.string().trim().max(60, "Keep the category under 60 characters"),
  shareWith: z.array(z.uuid()).max(500),
});
const id = z.uuid();
const done = () => revalidatePath("/ideas");

export async function createIdeaAction(input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await createIdea(cur, ideaSchema.parse(input));
    done();
    return null;
  });
}

export async function updateIdeaAction(ideaId: string, input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await updateIdea(cur, id.parse(ideaId), ideaSchema.parse(input));
    done();
    return null;
  });
}

export async function deleteIdeaAction(ideaId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    await deleteIdea(cur, id.parse(ideaId));
    done();
    return null;
  });
}

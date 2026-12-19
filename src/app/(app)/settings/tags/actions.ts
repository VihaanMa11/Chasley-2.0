"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { run } from "@/lib/action";
import { requireCurrent } from "@/lib/current";
import { createTag, deleteTag, parseInput, tagSchema, updateTag } from "@/server/settings";

const id = z.uuid();
const done = () => revalidatePath("/", "layout");

export async function createTagAction(input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    const row = await createTag(cur, parseInput(tagSchema, input));
    done();
    return row;
  });
}

export async function updateTagAction(tagId: string, input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await updateTag(cur, id.parse(tagId), parseInput(tagSchema, input));
    done();
    return null;
  });
}

export async function deleteTagAction(tagId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    await deleteTag(cur, id.parse(tagId));
    done();
    return null;
  });
}

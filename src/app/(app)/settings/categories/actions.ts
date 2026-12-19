"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { run } from "@/lib/action";
import { requireCurrent } from "@/lib/current";
import { categorySchema, createCategory, deleteCategory, moveCategory, parseInput, updateCategory } from "@/server/settings";

const id = z.uuid();
// categories appear in the task form, filters and lists everywhere
const done = () => revalidatePath("/", "layout");

export async function createCategoryAction(input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    const row = await createCategory(cur, parseInput(categorySchema, input));
    done();
    return row;
  });
}

export async function updateCategoryAction(categoryId: string, input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await updateCategory(cur, id.parse(categoryId), parseInput(categorySchema, input));
    done();
    return null;
  });
}

export async function moveCategoryAction(categoryId: string, dir: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await moveCategory(cur, id.parse(categoryId), z.enum(["up", "down"]).parse(dir));
    done();
    return null;
  });
}

export async function deleteCategoryAction(categoryId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    await deleteCategory(cur, id.parse(categoryId));
    done();
    return null;
  });
}

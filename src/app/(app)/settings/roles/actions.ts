"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { run } from "@/lib/action";
import { requireCurrent } from "@/lib/current";
import { createCustomRole, customRoleSchema, deleteCustomRole, saveRoleMatrix, updateCustomRole } from "@/server/roles";

const permMap = z.record(z.string().max(64), z.union([z.string().max(32), z.boolean()]));
const matrixSchema = z.object({
  manager: permMap,
  member: permMap,
  custom: z.record(z.uuid(), permMap),
});
// permissions change what everyone sees (nav, buttons), so refresh the whole app
const done = () => revalidatePath("/", "layout");

export async function saveRoleMatrixAction(input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await saveRoleMatrix(cur, matrixSchema.parse(input));
    done();
    return null;
  });
}

export async function createCustomRoleAction(input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    const r = await createCustomRole(cur, customRoleSchema.parse(input));
    done();
    return r;
  });
}

export async function updateCustomRoleAction(id: string, input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    const r = await updateCustomRole(cur, z.uuid().parse(id), customRoleSchema.parse(input));
    done();
    return r;
  });
}

export async function deleteCustomRoleAction(id: string) {
  return run(async () => {
    const cur = await requireCurrent();
    const r = await deleteCustomRole(cur, z.uuid().parse(id));
    done();
    return r;
  });
}

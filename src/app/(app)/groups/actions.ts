"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { run } from "@/lib/action";
import { requireCurrent } from "@/lib/current";
import { createGroup, deleteGroup, updateGroup } from "@/server/groups";

const groupSchema = z.object({
  name: z.string().trim().min(1, "Give the group a name").max(100, "Up to 100 characters"),
  description: z.string().trim().max(500, "Up to 500 characters").nullish(),
  isPublic: z.boolean(),
  imageUrl: z
    .string()
    .max(400)
    .regex(/^\/api\/files\/[a-zA-Z0-9/_.-]+$/, "Upload the image again")
    .nullish(),
  memberIds: z.array(z.uuid()).max(500),
});
const id = z.uuid();

// group names appear in the task form and filters, which come from the app layout
const done = () => revalidatePath("/", "layout");

export async function createGroupAction(input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    const g = await createGroup(cur, groupSchema.parse(input));
    done();
    return g.id;
  });
}

export async function updateGroupAction(groupId: string, input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await updateGroup(cur, id.parse(groupId), groupSchema.parse(input));
    done();
    return null;
  });
}

export async function deleteGroupAction(groupId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    await deleteGroup(cur, id.parse(groupId));
    done();
    return null;
  });
}

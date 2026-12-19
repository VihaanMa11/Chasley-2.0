"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MEMBER_FIELDS } from "@/components/team/member-csv";
import { run } from "@/lib/action";
import { requireCurrent } from "@/lib/current";
import {
  createMember,
  deleteAllTasksOf,
  importMembers,
  memberCreateSchema,
  memberFieldsSchema,
  memberTaskSummary,
  reassignAllTasks,
  removeMember,
  resetMemberPassword,
  updateMember,
} from "@/server/team";

const id = z.uuid();
// member lists feed the whole app (assignee pickers, filters), so refresh everything
const done = () => revalidatePath("/", "layout");

export async function createMemberAction(input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    const r = await createMember(cur, memberCreateSchema.parse(input));
    done();
    return r;
  });
}

export async function updateMemberAction(userId: string, input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    const r = await updateMember(cur, id.parse(userId), memberFieldsSchema.parse(input));
    done();
    return r;
  });
}

export async function resetPasswordAction(userId: string, password: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    const r = await resetMemberPassword(cur, id.parse(userId), z.string().max(200).parse(password));
    return r;
  });
}

export async function memberTaskSummaryAction(userId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    return memberTaskSummary(cur, id.parse(userId));
  });
}

export async function reassignAllTasksAction(fromId: string, toId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    const r = await reassignAllTasks(cur, id.parse(fromId), id.parse(toId));
    done();
    return r;
  });
}

export async function deleteAllTasksAction(userId: string, stopRepeating: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    const r = await deleteAllTasksOf(cur, id.parse(userId), { stopRepeating: z.boolean().parse(stopRepeating) });
    done();
    return r;
  });
}

export async function removeMemberAction(userId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    const r = await removeMember(cur, id.parse(userId));
    done();
    return r;
  });
}

const csvRow = z.object(Object.fromEntries(MEMBER_FIELDS.map((f) => [f, z.string().max(300).optional()])));
const importSchema = z.object({
  rows: z.array(csvRow).min(1, "The file has no member rows").max(500, "Upload up to 500 members at a time"),
  defaultPassword: z.string().max(200).optional(),
  commit: z.boolean(),
});

export async function importMembersAction(input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    const d = importSchema.parse(input);
    const r = await importMembers(cur, d.rows, { commit: d.commit, defaultPassword: d.defaultPassword || undefined });
    if (d.commit) done();
    return r;
  });
}

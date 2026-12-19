"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { run } from "@/lib/action";
import { requireCurrent } from "@/lib/current";
import {
  createNotice,
  deleteNotice,
  markAllNoticesRead,
  markNoticeRead,
  setNoticePinned,
  updateNotice,
} from "@/server/notices";

const noticeSchema = z.object({
  title: z.string().trim().min(1, "Give the notice a title").max(200),
  body: z.string().trim().min(1, "Write the notice").max(10_000),
  pinned: z.boolean(),
});
const id = z.uuid();
const done = () => revalidatePath("/notices");

export async function createNoticeAction(input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await createNotice(cur, noticeSchema.parse(input));
    done();
    return null;
  });
}

export async function updateNoticeAction(noticeId: string, input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await updateNotice(cur, id.parse(noticeId), noticeSchema.parse(input));
    done();
    return null;
  });
}

export async function setNoticePinnedAction(noticeId: string, pinned: boolean) {
  return run(async () => {
    const cur = await requireCurrent();
    await setNoticePinned(cur, id.parse(noticeId), z.boolean().parse(pinned));
    done();
    return null;
  });
}

export async function deleteNoticeAction(noticeId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    await deleteNotice(cur, id.parse(noticeId));
    done();
    return null;
  });
}

export async function markNoticeReadAction(noticeId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    await markNoticeRead(cur, id.parse(noticeId));
    done();
    return null;
  });
}

export async function markAllNoticesReadAction() {
  return run(async () => {
    const cur = await requireCurrent();
    await markAllNoticesRead(cur);
    done();
    return null;
  });
}

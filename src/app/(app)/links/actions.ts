"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { run } from "@/lib/action";
import { requireCurrent } from "@/lib/current";
import { createLink, deleteLink, updateLink } from "@/server/links";

const linkSchema = z.object({
  category: z.string().trim().max(60, "Keep the category under 60 characters"),
  title: z.string().trim().min(1, "Give the link a title").max(200),
  url: z.url({ protocol: /^https?$/, error: "Enter a full http or https address" }).max(2000),
  description: z.string().trim().max(1000).nullish(),
});
const id = z.uuid();
const done = () => revalidatePath("/links");

export async function createLinkAction(input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await createLink(cur, linkSchema.parse(input));
    done();
    return null;
  });
}

export async function updateLinkAction(linkId: string, input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await updateLink(cur, id.parse(linkId), linkSchema.parse(input));
    done();
    return null;
  });
}

export async function deleteLinkAction(linkId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    await deleteLink(cur, id.parse(linkId));
    done();
    return null;
  });
}

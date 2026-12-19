"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { run } from "@/lib/action";
import { requireCurrent } from "@/lib/current";
import { previewImport, runImport } from "@/server/import-export";
import { parseInput } from "@/server/settings";

const csvSchema = z.string().min(1, "The file is empty.").max(1_900_000, "The file is too big. Split it into smaller files.");
const optsSchema = z.object({ makeRepeating: z.boolean(), skipDuplicates: z.boolean() });

export async function previewImportAction(csv: string, opts: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    return previewImport(cur, parseInput(csvSchema, csv), parseInput(optsSchema, opts));
  });
}

export async function runImportAction(csv: string, opts: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    const res = await runImport(cur, parseInput(csvSchema, csv), parseInput(optsSchema, opts));
    revalidatePath("/", "layout");
    return res;
  });
}

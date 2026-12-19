"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { run } from "@/lib/action";
import { requireCurrent } from "@/lib/current";
import { addHoliday, deleteHoliday, holidaySchema, parseInput } from "@/server/settings";

export async function addHolidayAction(input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await addHoliday(cur, parseInput(holidaySchema, input));
    revalidatePath("/tasks/holidays");
    return null;
  });
}

export async function deleteHolidayAction(holidayId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    await deleteHoliday(cur, z.uuid().parse(holidayId));
    revalidatePath("/tasks/holidays");
    return null;
  });
}

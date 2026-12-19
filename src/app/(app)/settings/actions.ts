"use server";

import { revalidatePath } from "next/cache";
import { run } from "@/lib/action";
import { requireCurrent } from "@/lib/current";
import { generalSchema, notificationSettingsSchema, parseInput, saveGeneralSettings, saveNotificationSettings } from "@/server/settings";

export async function saveGeneralAction(input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await saveGeneralSettings(cur, parseInput(generalSchema, input));
    revalidatePath("/", "layout");
    return null;
  });
}

export async function saveNotificationsAction(input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await saveNotificationSettings(cur, parseInput(notificationSettingsSchema, input));
    revalidatePath("/", "layout");
    return null;
  });
}

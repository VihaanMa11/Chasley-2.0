"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { run } from "@/lib/action";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { requireCurrent } from "@/lib/current";
import { changeOwnPassword, profileSchema, setOwnAvatar, signOutOtherSessions, updateOwnProfile } from "@/server/team";

/** Id of the session making this request (sessions.id is the sha256 of the cookie token). */
async function currentSessionId(): Promise<string | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? createHash("sha256").update(token).digest("hex") : null;
}

export async function updateProfileAction(input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await updateOwnProfile(cur, profileSchema.parse(input));
    revalidatePath("/", "layout");
    return null;
  });
}

const storageKey = z
  .string()
  .regex(/^[a-zA-Z0-9/_.-]+$/)
  .max(300)
  .nullable();

export async function setAvatarAction(key: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    const url = await setOwnAvatar(cur, storageKey.parse(key));
    revalidatePath("/", "layout");
    return url;
  });
}

export async function changePasswordAction(input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    const d = z.object({ current: z.string().max(200), next: z.string().max(200) }).parse(input);
    await changeOwnPassword(cur, d.current, d.next, await currentSessionId());
    revalidatePath("/profile");
    return null;
  });
}

export async function signOutOtherDevicesAction() {
  return run(async () => {
    const cur = await requireCurrent();
    const n = await signOutOtherSessions(cur, await currentSessionId());
    revalidatePath("/profile");
    return n;
  });
}

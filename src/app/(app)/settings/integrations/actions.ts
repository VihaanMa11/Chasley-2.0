"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { run } from "@/lib/action";
import { requireCurrent } from "@/lib/current";
import {
  apiKeySchema,
  createApiKey,
  createWebhook,
  deleteWebhook,
  parseInput,
  queueWebhookTest,
  revokeApiKey,
  rotateWebhookSecret,
  setWebhookActive,
  updateWebhook,
  webhookSchema,
} from "@/server/settings";

const id = z.uuid();
const done = () => revalidatePath("/settings/integrations");

export async function createWebhookAction(input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    const res = await createWebhook(cur, parseInput(webhookSchema, input));
    done();
    return res;
  });
}

export async function updateWebhookAction(webhookId: string, input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    await updateWebhook(cur, id.parse(webhookId), parseInput(webhookSchema, input));
    done();
    return null;
  });
}

export async function setWebhookActiveAction(webhookId: string, active: boolean) {
  return run(async () => {
    const cur = await requireCurrent();
    await setWebhookActive(cur, id.parse(webhookId), z.boolean().parse(active));
    done();
    return null;
  });
}

export async function rotateWebhookSecretAction(webhookId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    const res = await rotateWebhookSecret(cur, id.parse(webhookId));
    done();
    return res;
  });
}

export async function deleteWebhookAction(webhookId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    await deleteWebhook(cur, id.parse(webhookId));
    done();
    return null;
  });
}

export async function testWebhookAction(webhookId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    await queueWebhookTest(cur, id.parse(webhookId));
    done();
    return null;
  });
}

export async function createApiKeyAction(input: unknown) {
  return run(async () => {
    const cur = await requireCurrent();
    const res = await createApiKey(cur, parseInput(apiKeySchema, input));
    done();
    return res;
  });
}

export async function revokeApiKeyAction(keyId: string) {
  return run(async () => {
    const cur = await requireCurrent();
    await revokeApiKey(cur, id.parse(keyId));
    done();
    return null;
  });
}

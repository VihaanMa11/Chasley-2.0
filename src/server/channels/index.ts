import { closeEmail, sendEmail } from "./email";
import { sendPush } from "./push";
import type { ChannelSender } from "./types";
import { sendWebhook } from "./webhook";
import { sendWhatsapp } from "./whatsapp";

export const SENDERS: Record<string, ChannelSender> = {
  email: sendEmail,
  whatsapp: sendWhatsapp,
  push: sendPush,
  webhook: sendWebhook,
};

/** Release pooled connections (SMTP) on shutdown. */
export function closeChannels() {
  closeEmail();
}

export type { ChannelSender, DeliveryRow, SendContext, SendResult } from "./types";

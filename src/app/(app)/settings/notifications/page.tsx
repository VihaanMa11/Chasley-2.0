import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NotificationsForm } from "@/components/settings/notifications-form";
import { requireCurrent } from "@/lib/current";
import { can } from "@/lib/permissions";
import { whatsappProvider } from "@/server/channels/whatsapp";
import { xpertApiConfig } from "@/server/channels/xpertapi";

export const metadata: Metadata = { title: "Notification settings" };

export default async function NotificationSettingsPage() {
  const cur = await requireCurrent();
  if (!can(cur, "customize.settings")) notFound();
  const s = cur.settings;
  return (
    <NotificationsForm
      timezone={cur.timezone}
      // only which provider sends and whether its secrets exist: their values never leave the server
      provider={{
        name: whatsappProvider(),
        tokenSet: !!process.env.WHATSAPP_TOKEN?.trim(),
        xpertApiSet: !!xpertApiConfig(),
      }}
      initial={{
        notifyEmail: s.notifyEmail,
        notifyWhatsapp: s.notifyWhatsapp,
        notifyPush: s.notifyPush,
        morningReminderEnabled: s.morningReminderEnabled,
        morningReminderTime: s.morningReminderTime,
        dailyReportEnabled: s.dailyReportEnabled,
        dailyReportTime: s.dailyReportTime,
        defaultReminders: s.defaultReminders,
        channelMatrix: s.channelMatrix,
        frequencyMatrix: s.frequencyMatrix,
        whatsapp: {
          phoneNumberId: s.whatsapp?.phoneNumberId ?? "",
          templateName: s.whatsapp?.templateName ?? "",
          templateLang: s.whatsapp?.templateLang ?? "en",
        },
      }}
    />
  );
}

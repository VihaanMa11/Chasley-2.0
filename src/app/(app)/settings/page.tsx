import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { GeneralForm } from "@/components/settings/general-form";
import { SECTION_HREF, visibleSections } from "@/components/settings/sections";
import { requireCurrent } from "@/lib/current";
import { can } from "@/lib/permissions";

export const metadata: Metadata = { title: "Settings" };

export default async function GeneralSettingsPage() {
  const cur = await requireCurrent();
  if (!can(cur, "customize.settings")) {
    // e.g. someone who may only manage categories: send them to what they can open
    const first = visibleSections(cur.perms)[0];
    redirect(first ? SECTION_HREF[first] : "/dashboard");
  }
  const ws = cur.workspace;
  const zones = Intl.supportedValuesOf("timeZone");
  if (!zones.includes(ws.timezone)) zones.unshift(ws.timezone);
  return (
    <GeneralForm
      timezones={zones}
      initial={{
        name: ws.name,
        industry: ws.industry ?? "",
        teamSize: ws.teamSize ?? "",
        timezone: ws.timezone,
        weeklyOffs: ws.weeklyOffs,
        remarksRequired: cur.settings.remarksRequired,
        attachmentRequired: cur.settings.attachmentRequired,
        imageRequired: cur.settings.imageRequired,
      }}
    />
  );
}

import type { Metadata } from "next";
import { NoticesView } from "@/components/notices/notices-view";
import { requireCurrent } from "@/lib/current";
import { can } from "@/lib/permissions";
import { listNotices } from "@/server/notices";

export const metadata: Metadata = { title: "Notices" };

export default async function NoticesPage() {
  const cur = await requireCurrent();
  const rows = await listNotices(cur);
  return <NoticesView rows={rows} canPost={can(cur, "notices.post")} />;
}

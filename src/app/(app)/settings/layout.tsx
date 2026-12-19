import { notFound } from "next/navigation";
import { visibleSections } from "@/components/settings/sections";
import { SettingsNav } from "@/components/settings/settings-nav";
import { requireCurrent } from "@/lib/current";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const cur = await requireCurrent();
  const visible = visibleSections(cur.perms);
  if (!visible.length) notFound();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">How your workspace works, its lists, and connections to other tools</p>
      </div>
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        <SettingsNav visible={visible} />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}

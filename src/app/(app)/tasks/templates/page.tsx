import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TemplatesView } from "@/components/templates/templates-view";
import { requireCurrent } from "@/lib/current";
import { can } from "@/lib/permissions";
import { listTemplates, templateCreators } from "@/server/templates";

export const metadata: Metadata = { title: "Task templates" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const isId = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

export default async function TemplatesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const cur = await requireCurrent();
  if (!can(cur, "template.view")) notFound();
  const sp = await searchParams;
  const q = one(sp.q).slice(0, 200);
  const createdBy = isId(one(sp.by)) ? one(sp.by) : "";
  const categoryId = isId(one(sp.cat)) ? one(sp.cat) : "";
  const [rows, creators] = await Promise.all([listTemplates(cur, { q, createdBy, categoryId }), templateCreators(cur)]);
  return (
    <TemplatesView
      rows={rows}
      creators={creators.map((c) => ({ id: c.id, name: `${c.firstName} ${c.lastName}`.trim() }))}
      q={q}
      createdBy={createdBy}
      categoryId={categoryId}
      perms={{
        create: can(cur, "template.create"),
        edit: can(cur, "template.edit"),
        remove: can(cur, "template.delete"),
        use: can(cur, "task.create"),
      }}
    />
  );
}

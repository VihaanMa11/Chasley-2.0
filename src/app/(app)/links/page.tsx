import type { Metadata } from "next";
import { LinksView } from "@/components/links/links-view";
import { requireCurrent } from "@/lib/current";
import { can } from "@/lib/permissions";
import { linkCategories, listLinks } from "@/server/links";

export const metadata: Metadata = { title: "Links" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function LinksPage({ searchParams }: { searchParams: Promise<SP> }) {
  const cur = await requireCurrent();
  const sp = await searchParams;
  const q = one(sp.q).slice(0, 200);
  const category = one(sp.cat).slice(0, 60);
  const [rows, categories] = await Promise.all([listLinks(cur, { q, category }), linkCategories(cur)]);
  return (
    <LinksView
      rows={rows}
      categories={categories}
      q={q}
      category={category}
      perms={{ add: can(cur, "links.add"), edit: can(cur, "links.edit"), remove: can(cur, "links.delete") }}
    />
  );
}

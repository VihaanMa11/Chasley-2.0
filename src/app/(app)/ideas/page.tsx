import type { Metadata } from "next";
import { IdeasView } from "@/components/ideas/ideas-view";
import { requireCurrent } from "@/lib/current";
import { IDEA_SORTS, IDEA_TABS, listIdeas, type IdeaSort, type IdeaTab } from "@/server/ideas";

export const metadata: Metadata = { title: "Idea Board" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const pick = <T extends string>(v: string, allowed: readonly T[], fallback: T): T =>
  (allowed as readonly string[]).includes(v) ? (v as T) : fallback;

export default async function IdeasPage({ searchParams }: { searchParams: Promise<SP> }) {
  const cur = await requireCurrent();
  const sp = await searchParams;
  const tab = pick<IdeaTab>(one(sp.tab), IDEA_TABS, "mine");
  const sort = pick<IdeaSort>(one(sp.sort), IDEA_SORTS, "newest");
  const q = one(sp.q).slice(0, 200);
  const category = one(sp.cat).slice(0, 60);
  const { rows, counts, categories } = await listIdeas(cur, { tab, sort, q, category });
  return <IdeasView rows={rows} counts={counts} categories={categories} tab={tab} sort={sort} q={q} category={category} />;
}

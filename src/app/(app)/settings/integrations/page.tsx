import type { Metadata } from "next";
import { and, desc, eq, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { apiKeys, users, webhooks } from "@/db/schema";
import { ApiKeysManager } from "@/components/settings/api-keys-manager";
import { SectionHeader } from "@/components/settings/section-header";
import { WebhooksManager } from "@/components/settings/webhooks-manager";
import { requireCurrent } from "@/lib/current";
import { can } from "@/lib/permissions";

export const metadata: Metadata = { title: "Integrations" };

export default async function IntegrationsPage() {
  const cur = await requireCurrent();
  if (!can(cur, "customize.integrations")) notFound();
  const ws = cur.workspaceId;

  const [hooks, keys, last] = await Promise.all([
    db
      .select({ id: webhooks.id, name: webhooks.name, url: webhooks.url, events: webhooks.events, active: webhooks.active, createdAt: webhooks.createdAt })
      .from(webhooks)
      .where(eq(webhooks.workspaceId, ws))
      .orderBy(desc(webhooks.createdAt)),
    db
      .select({
        id: apiKeys.id,
        name: apiKeys.name,
        prefix: apiKeys.prefix,
        createdAt: apiKeys.createdAt,
        lastUsedAt: apiKeys.lastUsedAt,
        revokedAt: apiKeys.revokedAt,
        createdBy: sql<string>`trim(${users.firstName} || ' ' || ${users.lastName})`,
      })
      .from(apiKeys)
      .innerJoin(users, eq(users.id, apiKeys.createdBy))
      .where(and(eq(apiKeys.workspaceId, ws)))
      .orderBy(sql`${apiKeys.revokedAt} is not null`, desc(apiKeys.createdAt)),
    // the latest delivery per webhook in the last 30 days, to show whether it works
    db.execute<{ webhook_id: string; status: string; error: string | null; event: string; created_at: Date | string }>(sql`
      select distinct on (payload->>'webhookId') payload->>'webhookId' as webhook_id, status, error, event, created_at
        from deliveries
       where workspace_id = ${ws} and channel = 'webhook' and created_at > now() - interval '30 days'
       order by payload->>'webhookId', created_at desc`),
  ]);
  const lastBy = new Map(
    [...last].map((r) => [r.webhook_id, { status: r.status, error: r.error, event: r.event, at: new Date(r.created_at).toISOString() }]),
  );
  const appUrl = process.env.APP_URL ?? "";

  return (
    <div className="max-w-4xl space-y-6">
      <SectionHeader title="Integrations" description="Send task events to other systems, and let them work with tasks through the API" />
      <WebhooksManager
        allowHttp={/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(appUrl)}
        hooks={hooks.map((h) => ({ ...h, createdAt: h.createdAt.toISOString(), last: lastBy.get(h.id) ?? null }))}
      />
      <ApiKeysManager
        keys={keys.map((k) => ({
          ...k,
          createdAt: k.createdAt.toISOString(),
          lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
          revokedAt: k.revokedAt?.toISOString() ?? null,
        }))}
      />
    </div>
  );
}

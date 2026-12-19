import type { deliveries } from "@/db/schema";
import type { WorkspaceSettings } from "@/lib/types";
import type { Q } from "@/server/notify";

/** What a channel did with one delivery. `retry` errors are retried with backoff; `failed` is final. */
export type SendResult =
  | { status: "sent" }
  | { status: "skipped"; reason: string }
  | { status: "retry"; error: string }
  | { status: "failed"; error: string };

export type DeliveryRow = typeof deliveries.$inferSelect;

export type Recipient = {
  id: string;
  email: string;
  firstName: string;
  phone: string | null;
  countryCode: string;
};

export type SendContext = {
  q: Q;
  /** the delivery's user, when it has one (not for webhooks) */
  user: Recipient | null;
  settings: WorkspaceSettings;
  workspaceName: string;
};

export type ChannelSender = (d: DeliveryRow, ctx: SendContext) => Promise<SendResult>;

/** The fields every notification payload carries (see notify.ts). */
export type MessagePayload = {
  title: string;
  body: string;
  url: string;
  taskId?: string | null;
  seqNo?: number | null;
  /** label for the link button in emails; defaults to "Open task" */
  linkLabel?: string;
  /** optional table, rendered in emails (daily report) */
  table?: { headers: string[]; rows: string[][] };
};

export function messageOf(d: DeliveryRow): MessagePayload {
  const p = d.payload ?? {};
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const table = p.table as MessagePayload["table"] | undefined;
  return {
    title: str(p.title) || "Notification",
    body: str(p.body),
    url: str(p.url),
    taskId: typeof p.taskId === "string" ? p.taskId : null,
    seqNo: typeof p.seqNo === "number" ? p.seqNo : null,
    linkLabel: str(p.linkLabel) || undefined,
    table:
      table && Array.isArray(table.headers) && Array.isArray(table.rows)
        ? { headers: table.headers.map(String), rows: table.rows.map((r) => (Array.isArray(r) ? r.map(String) : [])) }
        : undefined,
  };
}

export const appName = () => process.env.APP_NAME?.trim() || "Team Tasks";

/** Short, log-safe description of an error: a code or class name, never a message body. */
export function errorCode(e: unknown): string {
  if (e && typeof e === "object") {
    const o = e as { code?: unknown; name?: unknown; cause?: unknown };
    if (typeof o.code === "string" && o.code) return o.code;
    if (o.cause) return errorCode(o.cause);
    if (typeof o.name === "string" && o.name && o.name !== "Error") return o.name;
  }
  return "error";
}

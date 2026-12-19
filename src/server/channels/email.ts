import nodemailer, { type Transporter } from "nodemailer";
import { appName, messageOf, type ChannelSender, type MessagePayload } from "./types";

type SmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
};

export function smtpConfig(env: Record<string, string | undefined> = process.env): SmtpConfig | null {
  const host = env.SMTP_HOST?.trim();
  const from = env.SMTP_FROM?.trim();
  if (!host || !from) return null;
  const secure = env.SMTP_SECURE === "true";
  const port = Number(env.SMTP_PORT) || (secure ? 465 : 587);
  return { host, port, secure, user: env.SMTP_USER || undefined, pass: env.SMTP_PASS || undefined, from };
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const safeHref = (u: string) => (/^https?:\/\//i.test(u) ? u : "");

/** Subject, plain-text and HTML bodies for one notification. Pure, so it can be tested. */
export function renderEmail(m: MessagePayload, name = appName()): { subject: string; text: string; html: string } {
  const subject = m.title.replace(/[\r\n]+/g, " ").slice(0, 250);
  const href = safeHref(m.url);
  const label = m.linkLabel ?? (m.taskId || m.seqNo ? "Open task" : `Open ${name}`);

  const textParts = [m.title, "", m.body];
  if (m.table?.rows.length) {
    textParts.push("", m.table.headers.join(" | "), ...m.table.rows.map((r) => r.join(" | ")));
  }
  if (href) textParts.push("", `${label}: ${href}`);
  textParts.push("", "—", `${name}`);
  const text = textParts.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";

  const paragraphs = m.body
    .split(/\n{2,}/)
    .filter((p) => p.trim())
    .map((p) => `<p style="margin:0 0 12px;line-height:1.5">${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  const cell = "padding:6px 10px;border-bottom:1px solid #e5e7eb;text-align:left;font-size:13px";
  const table = m.table?.rows.length
    ? `<table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin:4px 0 16px">` +
      `<tr>${m.table.headers.map((h) => `<th style="${cell};color:#6b7280;font-weight:600">${esc(h)}</th>`).join("")}</tr>` +
      m.table.rows.map((r) => `<tr>${r.map((c) => `<td style="${cell}">${esc(c)}</td>`).join("")}</tr>`).join("") +
      `</table>`
    : "";
  const button = href
    ? `<p style="margin:20px 0 0"><a href="${esc(href)}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;padding:9px 16px;border-radius:6px;font-weight:600;font-size:14px">${esc(label)}</a></p>`
    : "";

  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f5f7;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #e5e7eb;border-radius:10px">
<tr><td style="padding:18px 24px;border-bottom:1px solid #e5e7eb;font-size:13px;font-weight:600;color:#0f766e">${esc(name)}</td></tr>
<tr><td style="padding:22px 24px 24px;font-size:14px">
<h1 style="margin:0 0 14px;font-size:17px;line-height:1.35;font-weight:600">${esc(m.title)}</h1>
${paragraphs}${table}${button}
</td></tr>
</table>
<p style="margin:14px 0 0;font-size:12px;color:#9ca3af">Sent by ${esc(name)}. Your admin controls which notifications go out by email.</p>
</td></tr>
</table>
</body></html>`;
  return { subject, text, html };
}

let cached: { key: string; transport: Transporter } | null = null;

function transportFor(cfg: SmtpConfig): Transporter {
  const key = JSON.stringify([cfg.host, cfg.port, cfg.secure, cfg.user]);
  if (cached?.key === key) return cached.transport;
  cached?.transport.close();
  const transport = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined,
    pool: true,
    maxConnections: 3,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });
  cached = { key, transport };
  return transport;
}

export function closeEmail() {
  cached?.transport.close();
  cached = null;
}

export const sendEmail: ChannelSender = async (d, ctx) => {
  const cfg = smtpConfig();
  if (!cfg) return { status: "skipped", reason: "SMTP is not configured" };
  if (!ctx.user?.email) return { status: "skipped", reason: "recipient has no email address" };
  const { subject, text, html } = renderEmail(messageOf(d));
  try {
    await transportFor(cfg).sendMail({ from: cfg.from, to: ctx.user.email, subject, text, html });
    return { status: "sent" };
  } catch (e) {
    const err = e as { responseCode?: number; code?: string };
    const rc = typeof err.responseCode === "number" ? err.responseCode : 0;
    // a 5xx for this message (bad mailbox, rejected) won't get better by retrying;
    // a login failure is a server setting that may be fixed, so keep retrying that
    if (rc >= 500 && rc < 600 && err.code !== "EAUTH") return { status: "failed", error: `smtp: ${rc}` };
    return { status: "retry", error: `smtp: ${rc || err.code || "error"}` };
  }
};

import type { WorkspaceSettings } from "@/lib/types";
import { errorCode, messageOf, type ChannelSender } from "./types";
import { isFileDelivery, sendWhatsappFile } from "./whatsapp-files";
import { whatsappText, xpertApiConfig, xpertApiSendText } from "./xpertapi";

export const WHATSAPP_API = "https://graph.facebook.com/v21.0";

export type WhatsappProvider = "xpertapi" | "meta";

/** WHATSAPP_PROVIDER when set; otherwise XpertApi if its key is set, else Meta's Cloud API. */
export function whatsappProvider(env: Record<string, string | undefined> = process.env): WhatsappProvider {
  const p = env.WHATSAPP_PROVIDER?.trim().toLowerCase();
  if (p === "xpertapi" || p === "meta") return p;
  return env.XPERTAPI_API_KEY?.trim() ? "xpertapi" : "meta";
}

/** Whether the provider is set up: XpertApi's account, session and key, or Meta's phone number ID. */
export function whatsappConfigured(settings: WorkspaceSettings, env: Record<string, string | undefined> = process.env): boolean {
  return whatsappProvider(env) === "xpertapi" ? !!xpertApiConfig(env) : !!settings.whatsapp?.phoneNumberId;
}

/** WhatsApp messages go out only when the workspace switched the channel on and the provider is set up. */
export function whatsappReady(settings: WorkspaceSettings, env: Record<string, string | undefined> = process.env): boolean {
  return settings.notifyWhatsapp && whatsappConfigured(settings, env);
}

/** E.164 digits for a user: country code + national number, digits only. null when unusable. */
export function whatsappRecipient(countryCode: string | null | undefined, phone: string | null | undefined): string | null {
  if (!phone?.trim()) return null;
  const raw = phone.trim();
  // a number typed in international form already carries its country code
  const digits = raw.startsWith("+") || raw.startsWith("00")
    ? raw.replace(/\D/g, "").replace(/^00/, "")
    : (countryCode ?? "").replace(/\D/g, "") + raw.replace(/\D/g, "").replace(/^0+/, "");
  return /^\d{8,15}$/.test(digits) ? digits : null;
}

/** Template parameters may not contain newlines, tabs or long runs of spaces, nor be empty. */
export function templateText(s: string, max: number): string {
  const clean = s.replace(/\s+/g, " ").trim().slice(0, max);
  return clean || "-";
}

export function buildWhatsappMessage(
  to: string,
  tpl: { templateName: string; templateLang: string },
  title: string,
  body: string,
) {
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "template",
    template: {
      name: tpl.templateName,
      language: { code: tpl.templateLang || "en" },
      components: [
        {
          type: "body",
          parameters: [
            { type: "text", text: templateText(title, 300) },
            { type: "text", text: templateText(body, 700) },
          ],
        },
      ],
    },
  };
}

/** Plain text, or one task file, through XpertApi. */
export const sendWhatsappXpertApi: ChannelSender = async (d, ctx) => {
  const cfg = xpertApiConfig();
  if (!cfg) return { status: "skipped", reason: "WhatsApp (XpertApi) is not configured" };
  const to = whatsappRecipient(ctx.user?.countryCode, ctx.user?.phone);
  if (!to) return { status: "skipped", reason: "recipient has no usable phone number" };
  if (isFileDelivery(d)) return sendWhatsappFile(d, ctx, cfg, to);
  return xpertApiSendText(cfg, to, whatsappText(messageOf(d)));
};

export const sendWhatsapp: ChannelSender = (d, ctx) => {
  if (whatsappProvider() === "xpertapi") return sendWhatsappXpertApi(d, ctx);
  // Meta's approved templates are text only: never send a file's caption as if it were a message
  if (isFileDelivery(d)) return Promise.resolve({ status: "skipped", reason: "files need XpertApi" });
  return sendWhatsappMeta(d, ctx);
};

/** An approved template through Meta's WhatsApp Cloud API. */
export const sendWhatsappMeta: ChannelSender = async (d, ctx) => {
  const token = process.env.WHATSAPP_TOKEN?.trim();
  const wa = ctx.settings.whatsapp;
  if (!token || !wa?.phoneNumberId || !wa.templateName) return { status: "skipped", reason: "WhatsApp is not configured" };
  const to = whatsappRecipient(ctx.user?.countryCode, ctx.user?.phone);
  if (!to) return { status: "skipped", reason: "recipient has no usable phone number" };
  const m = messageOf(d);
  const url = `${WHATSAPP_API}/${encodeURIComponent(wa.phoneNumberId)}/messages`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(buildWhatsappMessage(to, wa, m.title, m.body)),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    return { status: "retry", error: `whatsapp: ${errorCode(e)}` };
  }
  if (res.ok) {
    await res.body?.cancel();
    return { status: "sent" };
  }
  // keep only Meta's numeric error code, never the message text
  let code = "";
  try {
    const j = (await res.json()) as { error?: { code?: number } };
    if (typeof j.error?.code === "number") code = ` code ${j.error.code}`;
  } catch {
    /* not JSON */
  }
  const error = `whatsapp: HTTP ${res.status}${code}`;
  const transient = res.status === 401 || res.status === 403 || res.status === 408 || res.status === 429 || res.status >= 500;
  return transient ? { status: "retry", error } : { status: "failed", error };
};

import { errorCode, messageOf, type ChannelSender } from "./types";

export const WHATSAPP_API = "https://graph.facebook.com/v21.0";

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

export const sendWhatsapp: ChannelSender = async (d, ctx) => {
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

import { appName, errorCode, type MessagePayload, type SendResult } from "./types";

/**
 * XpertApi: WhatsApp messages sent from a WhatsApp session linked to an XpertApi account.
 * One POST per message to {base}/users/{userId}/sessions/{session}/{action}, with the API key
 * in the JSON body. Only plain text ("send-text") is used so far.
 */

export const XPERTAPI_DEFAULT_BASE = "https://api.xpertapi.in";
/** WhatsApp's limit for one text message. */
export const WHATSAPP_TEXT_MAX = 4096;

export type XpertApiConfig = { baseUrl: string; userId: string; session: string; apiKey: string };

/** The account, session and key from the environment, or null when any is missing or the address is unusable. */
export function xpertApiConfig(env: Record<string, string | undefined> = process.env): XpertApiConfig | null {
  const apiKey = env.XPERTAPI_API_KEY?.trim();
  const userId = env.XPERTAPI_USER_ID?.trim();
  const session = env.XPERTAPI_SESSION?.trim();
  if (!apiKey || !userId || !session) return null;
  const baseUrl = (env.XPERTAPI_BASE_URL?.trim() || XPERTAPI_DEFAULT_BASE).replace(/\/+$/, "");
  let u: URL;
  try {
    u = new URL(baseUrl);
  } catch {
    return null;
  }
  // the key travels in the request body, so plain http is only allowed to this machine (tests)
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) return null;
  return { baseUrl, userId, session, apiKey };
}

export type XpertApiAction = "send-text" | "send-file" | "send-image" | "send-pdf";

export function xpertApiUrl(cfg: Pick<XpertApiConfig, "baseUrl" | "userId" | "session">, action: XpertApiAction): string {
  return `${cfg.baseUrl}/users/${encodeURIComponent(cfg.userId)}/sessions/${encodeURIComponent(cfg.session)}/${action}`;
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const safeHref = (u: string) => (/^https?:\/\//i.test(u) ? u : "");

/** A notification as one WhatsApp text: bold title, body, any table as lines, the link, and the app name. */
export function whatsappText(m: MessagePayload, name = appName()): string {
  const title = oneLine(m.title) || "Notification";
  // WhatsApp makes *text* bold; a title with its own asterisks is left plain
  const head = title.includes("*") ? title : `*${title}*`;

  const href = safeHref(m.url);
  const label = m.linkLabel ?? (m.taskId || m.seqNo ? "Open task" : `Open ${name}`);
  const tail = [href ? `${label}: ${href}` : "", `— ${name}`].filter(Boolean).join("\n\n");

  let middle = m.body.trim();
  if (m.table?.rows.length) {
    const lines = [m.table.headers.join(" | "), ...m.table.rows.map((r) => r.join(" | "))].join("\n");
    middle = middle ? `${middle}\n\n${lines}` : lines;
  }
  middle = middle.replace(/\n{3,}/g, "\n\n");

  // keep the title and the link whole; shorten the middle if the whole would be too long
  const room = WHATSAPP_TEXT_MAX - head.length - tail.length - 4; // the two blank-line joins
  if (middle.length > room) middle = room > 1 ? `${middle.slice(0, room - 1).trimEnd()}…` : "";
  return [head, middle, tail].filter(Boolean).join("\n\n");
}

/** E.164 digits only, the form XpertApi expects (country code first, no +). null when unusable. */
export function xpertApiNumber(raw: string): string | null {
  const digits = raw.replace(/[\s()+-]/g, "").replace(/^00/, "");
  return /^\d{8,15}$/.test(digits) ? digits : null;
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/**
 * A short, log-safe reason from XpertApi's reply: its message, on one line, without the API key or
 * anything that looks like a phone number, at most 120 characters.
 */
function reasonOf(j: Record<string, unknown> | null, apiKey: string): string {
  if (!j) return "";
  const pick = [j.message, j.error, j.msg, j.reason].find((v) => typeof v === "string" && v.trim()) as string | undefined;
  if (!pick) return "";
  let s = oneLine(pick);
  if (apiKey) s = s.split(apiKey).join("[key]");
  return s.replace(/\d{7,}/g, "[number]").slice(0, 120);
}

/** A reply that came back 2xx but says the message did not go. */
function saysFailed(j: Record<string, unknown> | null): boolean {
  if (!j) return false;
  if (j.success === false || j.status === false || j.ok === false) return true;
  if (typeof j.status === "string" && /^(error|fail|failed|failure)$/i.test(j.status.trim())) return true;
  return j.error !== undefined && j.error !== null && j.error !== false && j.error !== "";
}

/** POST one request to XpertApi and turn its reply into a delivery result. */
async function post(
  cfg: XpertApiConfig,
  action: XpertApiAction,
  body: string | FormData,
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<SendResult> {
  let res: Response;
  try {
    res = await fetchImpl(xpertApiUrl(cfg, action), {
      method: "POST",
      // FormData sets its own multipart Content-Type with the boundary
      headers: typeof body === "string" ? { "Content-Type": "application/json", Accept: "application/json" } : { Accept: "application/json" },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    return { status: "retry", error: `xpertapi: ${errorCode(e)}` };
  }

  let j: Record<string, unknown> | null = null;
  try {
    const text = (await res.text()).slice(0, 4000);
    const parsed: unknown = text ? JSON.parse(text) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) j = parsed as Record<string, unknown>;
  } catch {
    /* not JSON: judge by the status code alone */
  }

  if (res.ok && !saysFailed(j)) return { status: "sent" };

  const reason = reasonOf(j, cfg.apiKey);
  const error = `xpertapi: HTTP ${res.status}${reason ? ` (${reason})` : ""}`;
  // a 2xx that says it failed is usually a session that is reconnecting; key, account or session
  // problems (401/403/404) can be fixed in .env; all of those are worth another try later
  const transient =
    res.ok || [401, 403, 404, 408, 425, 429].includes(res.status) || res.status >= 500;
  return transient ? { status: "retry", error } : { status: "failed", error };
}

/** Send one WhatsApp text through XpertApi. */
export function xpertApiSendText(
  cfg: XpertApiConfig,
  number: string,
  message: string,
  fetchImpl: FetchLike = fetch,
): Promise<SendResult> {
  const body = JSON.stringify({ apiKey: cfg.apiKey, number, message: message.slice(0, WHATSAPP_TEXT_MAX) });
  return post(cfg, "send-text", body, fetchImpl, 15_000);
}

/** WhatsApp's caption limit for a file or image. */
export const WHATSAPP_CAPTION_MAX = 1024;
/** Largest file sent over WhatsApp from here (WhatsApp allows 100 MB for documents, less for images). */
export const WHATSAPP_FILE_MAX_BYTES = 100 * 1024 * 1024;
export const WHATSAPP_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

export type WhatsappFile = { data: Uint8Array; filename: string; mimeType: string };

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/**
 * Which XpertApi endpoint suits a file: photos as images (shown inline), PDFs as PDFs, anything
 * else as a document. Large photos go as documents, which keeps their full quality and size.
 */
export function xpertApiFileAction(f: Pick<WhatsappFile, "mimeType" | "data">): "send-image" | "send-pdf" | "send-file" {
  const type = f.mimeType.toLowerCase().split(";")[0].trim();
  if (IMAGE_TYPES.has(type) && f.data.byteLength <= WHATSAPP_IMAGE_MAX_BYTES) return "send-image";
  if (type === "application/pdf") return "send-pdf";
  return "send-file";
}

/** A file name safe to show in WhatsApp: no folders, no control characters, at most 120 characters. */
export function whatsappFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!clean) return "file";
  if (clean.length <= 120) return clean;
  const dot = clean.lastIndexOf(".");
  const ext = dot > 0 && clean.length - dot <= 10 ? clean.slice(dot) : "";
  return clean.slice(0, 120 - ext.length) + ext;
}

/**
 * Send one file through XpertApi as a multipart upload (field "file"), with an optional caption.
 * The endpoint follows the file type; see xpertApiFileAction.
 */
export function xpertApiSendFile(
  cfg: XpertApiConfig,
  number: string,
  file: WhatsappFile,
  caption = "",
  fetchImpl: FetchLike = fetch,
): Promise<SendResult> {
  if (file.data.byteLength === 0) return Promise.resolve({ status: "failed", error: "xpertapi: the file is empty" });
  if (file.data.byteLength > WHATSAPP_FILE_MAX_BYTES) {
    return Promise.resolve({ status: "failed", error: "xpertapi: the file is larger than WhatsApp allows (100 MB)" });
  }
  const action = xpertApiFileAction(file);
  const form = new FormData();
  form.append("apiKey", cfg.apiKey);
  form.append("number", number);
  const text = caption.trim().slice(0, WHATSAPP_CAPTION_MAX);
  if (text) form.append("caption", text);
  const name = whatsappFilename(file.filename);
  form.append("filename", name);
  form.append("file", new Blob([new Uint8Array(file.data)], { type: file.mimeType || "application/octet-stream" }), name);
  // uploads take longer than a text: allow a minute plus a second per megabyte
  return post(cfg, action, form, fetchImpl, 60_000 + Math.ceil(file.data.byteLength / 1_000_000) * 1_000);
}

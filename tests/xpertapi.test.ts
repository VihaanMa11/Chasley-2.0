import { afterEach, describe, expect, it, vi } from "vitest";
import type { DeliveryRow, SendContext } from "@/server/channels/types";
import { sendWhatsapp, whatsappConfigured, whatsappProvider, whatsappReady } from "@/server/channels/whatsapp";
import {
  WHATSAPP_IMAGE_MAX_BYTES,
  WHATSAPP_TEXT_MAX,
  whatsappFilename,
  whatsappText,
  xpertApiFileAction,
  xpertApiSendFile,
  xpertApiConfig,
  xpertApiNumber,
  xpertApiSendText,
  xpertApiUrl,
  type XpertApiConfig,
} from "@/server/channels/xpertapi";
import { resolveSettings } from "@/lib/settings";

const KEY = "test-key-abc123";
const CFG: XpertApiConfig = { baseUrl: "https://api.xpertapi.in", userId: "1234567890", session: "office", apiKey: KEY };
const ENV = { XPERTAPI_USER_ID: "1234567890", XPERTAPI_SESSION: "office", XPERTAPI_API_KEY: KEY };

const reply = (status: number, body: unknown) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("xpertapi settings", () => {
  it("reads the account, session and key, with the default address", () => {
    expect(xpertApiConfig({ ...ENV, XPERTAPI_API_KEY: ` ${KEY} ` })).toEqual(CFG);
    expect(xpertApiConfig({ ...ENV, XPERTAPI_BASE_URL: "https://api.xpertapi.in///" })?.baseUrl).toBe("https://api.xpertapi.in");
  });

  it("is off when anything is missing or the address is not https", () => {
    expect(xpertApiConfig({ ...ENV, XPERTAPI_API_KEY: "" })).toBeNull();
    expect(xpertApiConfig({ ...ENV, XPERTAPI_USER_ID: undefined })).toBeNull();
    expect(xpertApiConfig({ ...ENV, XPERTAPI_SESSION: "  " })).toBeNull();
    expect(xpertApiConfig({ ...ENV, XPERTAPI_BASE_URL: "http://api.xpertapi.in" })).toBeNull();
    expect(xpertApiConfig({ ...ENV, XPERTAPI_BASE_URL: "not a url" })).toBeNull();
    expect(xpertApiConfig({ ...ENV, XPERTAPI_BASE_URL: "http://127.0.0.1:9999" })?.baseUrl).toBe("http://127.0.0.1:9999");
  });

  it("builds the send-text address", () => {
    expect(xpertApiUrl(CFG, "send-text")).toBe("https://api.xpertapi.in/users/1234567890/sessions/office/send-text");
    expect(xpertApiUrl({ ...CFG, session: "a b/c" }, "send-text")).toBe(
      "https://api.xpertapi.in/users/1234567890/sessions/a%20b%2Fc/send-text",
    );
  });

  it("chooses the provider", () => {
    expect(whatsappProvider({})).toBe("meta");
    expect(whatsappProvider({ XPERTAPI_API_KEY: KEY })).toBe("xpertapi");
    expect(whatsappProvider({ XPERTAPI_API_KEY: KEY, WHATSAPP_PROVIDER: "meta" })).toBe("meta");
    expect(whatsappProvider({ WHATSAPP_PROVIDER: " XpertApi " })).toBe("xpertapi");
  });

  it("is ready only when switched on and set up", () => {
    const on = resolveSettings({ notifyWhatsapp: true });
    const off = resolveSettings({ notifyWhatsapp: false });
    expect(whatsappReady(on, { ...ENV, WHATSAPP_PROVIDER: "xpertapi" })).toBe(true);
    expect(whatsappReady(off, { ...ENV, WHATSAPP_PROVIDER: "xpertapi" })).toBe(false);
    expect(whatsappReady(on, { WHATSAPP_PROVIDER: "xpertapi", XPERTAPI_USER_ID: "1", XPERTAPI_SESSION: "s" })).toBe(false);
    // Meta still needs its phone number ID
    expect(whatsappConfigured(on, {})).toBe(false);
    const meta = resolveSettings({ notifyWhatsapp: true, whatsapp: { phoneNumberId: "105", templateName: "t", templateLang: "en" } });
    expect(whatsappReady(meta, {})).toBe(true);
  });

  it("cleans up a typed number", () => {
    expect(xpertApiNumber("91 98765 43210")).toBe("919876543210");
    expect(xpertApiNumber("+91-9876543210")).toBe("919876543210");
    expect(xpertApiNumber("0091 9876543210")).toBe("919876543210");
    expect(xpertApiNumber("12345")).toBeNull();
    expect(xpertApiNumber("91abc")).toBeNull();
  });
});

describe("xpertapi message text", () => {
  it("has a bold title, the body, the link and the app name", () => {
    const t = whatsappText({ title: "New task  #12", body: "Call the bank\n\n\n\nbefore noon", url: "https://tasks.example.com/tasks/my?task=12", seqNo: 12 }, "Team Tasks");
    expect(t).toBe("*New task #12*\n\nCall the bank\n\nbefore noon\n\nOpen task: https://tasks.example.com/tasks/my?task=12\n\n— Team Tasks");
  });

  it("drops unsafe links and keeps a title with asterisks plain", () => {
    const t = whatsappText({ title: "Big *sale*", body: "", url: "javascript:alert(1)" }, "Team Tasks");
    expect(t).toBe("Big *sale*\n\n— Team Tasks");
  });

  it("lists table rows", () => {
    const t = whatsappText({ title: "Report", body: "Today", url: "", table: { headers: ["Name", "Done"], rows: [["Asha", "3"]] } }, "X");
    expect(t).toContain("Today\n\nName | Done\nAsha | 3");
  });

  it("stays within WhatsApp's limit and keeps the link", () => {
    const url = "https://tasks.example.com/tasks/my?task=1";
    const t = whatsappText({ title: "Long", body: "x".repeat(10_000), url, seqNo: 1 }, "Team Tasks");
    expect(t.length).toBeLessThanOrEqual(WHATSAPP_TEXT_MAX);
    expect(t).toContain(`Open task: ${url}`);
    expect(t).toContain("…");
  });
});

describe("xpertapi sending", () => {
  it("posts the key, number and message as JSON", async () => {
    const f = vi.fn(async () => reply(200, { success: true }));
    const r = await xpertApiSendText(CFG, "919876543210", "Hello", f);
    expect(r).toEqual({ status: "sent" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.xpertapi.in/users/1234567890/sessions/office/send-text");
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("error");
    expect(JSON.parse(String(init.body))).toEqual({ apiKey: KEY, number: "919876543210", message: "Hello" });
    expect(url).not.toContain(KEY);
  });

  it("counts a 2xx without a failure flag as sent, even when it isn't JSON", async () => {
    expect(await xpertApiSendText(CFG, "91", "x", async () => reply(200, "OK"))).toEqual({ status: "sent" });
    expect(await xpertApiSendText(CFG, "91", "x", async () => new Response(null, { status: 204 }))).toEqual({ status: "sent" });
    expect(await xpertApiSendText(CFG, "91", "x", async () => reply(200, { status: "success", error: null }))).toEqual({ status: "sent" });
  });

  it("retries a 2xx that says it failed, with a safe reason", async () => {
    const r = await xpertApiSendText(CFG, "919876543210", "x", async () =>
      reply(200, { success: false, message: `Session office not connected for 919876543210 (key ${KEY})` }),
    );
    expect(r.status).toBe("retry");
    const error = r.status === "retry" ? r.error : "";
    expect(error).toBe("xpertapi: HTTP 200 (Session office not connected for [number] (key [key]))");
    expect(error).not.toContain(KEY);
  });

  it("retries key, session and server problems; gives up on bad requests", async () => {
    for (const s of [401, 403, 404, 429, 500, 503]) {
      expect((await xpertApiSendText(CFG, "91", "x", async () => reply(s, { error: "nope" }))).status).toBe("retry");
    }
    const bad = await xpertApiSendText(CFG, "91", "x", async () => reply(400, { message: "Invalid number" }));
    expect(bad).toEqual({ status: "failed", error: "xpertapi: HTTP 400 (Invalid number)" });
  });

  it("retries when the network fails", async () => {
    const r = await xpertApiSendText(CFG, "91", "x", async () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
    });
    expect(r).toEqual({ status: "retry", error: "xpertapi: ECONNREFUSED" });
  });
});

describe("whatsapp channel through xpertapi", () => {
  const settings = resolveSettings({ notifyWhatsapp: true });
  const delivery = {
    id: "d1",
    channel: "whatsapp",
    payload: { title: "Task due", body: "Pay rent", url: "https://tasks.example.com/tasks/my?task=3", seqNo: 3 },
  } as unknown as DeliveryRow;
  const ctx = (phone: string | null): SendContext => ({
    q: {} as SendContext["q"],
    user: { id: "u1", email: "a@example.test", firstName: "A", phone, countryCode: "+91" },
    settings,
    workspaceName: "Acme",
  });

  it("sends the text to the person's number with the country code", async () => {
    for (const [k, val] of Object.entries({ ...ENV, WHATSAPP_PROVIDER: "xpertapi" })) vi.stubEnv(k, val);
    const f = vi.fn(async () => reply(200, { success: true }));
    vi.stubGlobal("fetch", f);
    expect(await sendWhatsapp(delivery, ctx("98765 43210"))).toEqual({ status: "sent" });
    const body = JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.number).toBe("919876543210");
    expect(body.message).toContain("*Task due*");
    expect(body.message).toContain("Pay rent");
  });

  it("skips people without a phone number, and skips when not set up", async () => {
    for (const [k, val] of Object.entries({ ...ENV, WHATSAPP_PROVIDER: "xpertapi" })) vi.stubEnv(k, val);
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect((await sendWhatsapp(delivery, ctx(null))).status).toBe("skipped");
    vi.stubEnv("XPERTAPI_API_KEY", "");
    expect(await sendWhatsapp(delivery, ctx("9876543210"))).toEqual({ status: "skipped", reason: "WhatsApp (XpertApi) is not configured" });
    expect(f).not.toHaveBeenCalled();
  });
});

describe("xpertapi files", () => {
  const bytes = (n: number) => new Uint8Array(n).fill(65);

  it("picks the endpoint by file type", () => {
    expect(xpertApiFileAction({ mimeType: "image/jpeg", data: bytes(10) })).toBe("send-image");
    expect(xpertApiFileAction({ mimeType: "IMAGE/PNG; charset=binary", data: bytes(10) })).toBe("send-image");
    expect(xpertApiFileAction({ mimeType: "image/png", data: bytes(WHATSAPP_IMAGE_MAX_BYTES + 1) })).toBe("send-file");
    expect(xpertApiFileAction({ mimeType: "image/gif", data: bytes(10) })).toBe("send-file");
    expect(xpertApiFileAction({ mimeType: "application/pdf", data: bytes(10) })).toBe("send-pdf");
    expect(xpertApiFileAction({ mimeType: "text/csv", data: bytes(10) })).toBe("send-file");
  });

  it("cleans file names", () => {
    expect(whatsappFilename("../../etc/passwd")).toBe("passwd");
    expect(whatsappFilename("C:\\Users\\a\\Bill 12.pdf")).toBe("Bill 12.pdf");
    expect(whatsappFilename("bad\u0007name.txt")).toBe("badname.txt");
    expect(whatsappFilename("   ")).toBe("file");
    const long = whatsappFilename(`${"x".repeat(200)}.xlsx`);
    expect(long.length).toBe(120);
    expect(long.endsWith(".xlsx")).toBe(true);
  });

  it("uploads the file with the key, number, caption and name as multipart form data", async () => {
    const f = vi.fn(async () => reply(200, { success: true }));
    const r = await xpertApiSendFile(CFG, "919876543210", { data: bytes(3), filename: "dir/Bill 7.pdf", mimeType: "application/pdf" }, "  Your bill  ", f);
    expect(r).toEqual({ status: "sent" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.xpertapi.in/users/1234567890/sessions/office/send-pdf");
    expect(init.headers).toEqual({ Accept: "application/json" });
    const form = init.body as FormData;
    expect(form.get("apiKey")).toBe(KEY);
    expect(form.get("number")).toBe("919876543210");
    expect(form.get("caption")).toBe("Your bill");
    expect(form.get("filename")).toBe("Bill 7.pdf");
    const file = form.get("file") as File;
    expect(file.name).toBe("Bill 7.pdf");
    expect(file.type).toBe("application/pdf");
    expect(file.size).toBe(3);
    expect(url).not.toContain(KEY);
  });

  it("sends images to send-image and leaves out an empty caption", async () => {
    const f = vi.fn(async () => reply(200, { success: true }));
    await xpertApiSendFile(CFG, "919876543210", { data: bytes(5), filename: "photo.jpg", mimeType: "image/jpeg" }, "", f);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url.endsWith("/send-image")).toBe(true);
    expect((init.body as FormData).has("caption")).toBe(false);
  });

  it("refuses empty files and passes on XpertApi's errors", async () => {
    const f = vi.fn();
    expect(await xpertApiSendFile(CFG, "91", { data: bytes(0), filename: "a.txt", mimeType: "text/plain" }, "", f)).toEqual({
      status: "failed",
      error: "xpertapi: the file is empty",
    });
    expect(f).not.toHaveBeenCalled();
    const bad = await xpertApiSendFile(CFG, "91", { data: bytes(2), filename: "a.txt", mimeType: "text/plain" }, "", async () =>
      reply(400, { error: "file upload or fileUrl is required" }),
    );
    expect(bad).toEqual({ status: "failed", error: "xpertapi: HTTP 400 (file upload or fileUrl is required)" });
  });
});

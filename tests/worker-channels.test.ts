import { createHmac } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { renderEmail, smtpConfig } from "@/server/channels/email";
import { assertPublicUrl, guardedLookup, isPrivateAddress } from "@/server/channels/net-guard";
import { signWebhook, verifyWebhookSignature, webhookHeaders } from "@/server/channels/webhook";
import { buildWhatsappMessage, templateText, whatsappRecipient } from "@/server/channels/whatsapp";

describe("webhook signing", () => {
  const secret = "whsec_test_123";
  const body = JSON.stringify({ event: "task_created", task: { number: "T-1" } });

  it("signs '<timestamp>.<body>' with HMAC-SHA256", () => {
    const expected = createHmac("sha256", secret).update(`1766059200.${body}`).digest("hex");
    expect(signWebhook(secret, 1766059200, body)).toBe(`sha256=${expected}`);
  });

  it("sends the documented headers", () => {
    const h = webhookHeaders({ event: "task_created", deliveryId: "d-1", timestamp: 1766059200, secret, body });
    expect(h["Content-Type"]).toBe("application/json");
    expect(h["X-Webhook-Event"]).toBe("task_created");
    expect(h["X-Webhook-Id"]).toBe("d-1");
    expect(h["X-Webhook-Timestamp"]).toBe("1766059200");
    expect(h["X-Webhook-Signature"]).toBe(signWebhook(secret, 1766059200, body));
    expect(h["User-Agent"]).toMatch(/-Webhooks$/);
  });

  it("verifies on the receiving side and rejects tampering or old timestamps", () => {
    const sig = signWebhook(secret, 1766059200, body);
    const ok = (s: string, b: string, ts = "1766059200", now = 1766059260) =>
      verifyWebhookSignature(secret, { timestamp: ts, signature: s }, b, { nowSec: now });
    expect(ok(sig, body)).toBe(true);
    expect(ok(sig, body.replace("T-1", "T-2"))).toBe(false);
    expect(ok(sig.replace(/.$/, "0"), body)).toBe(sig.endsWith("0"));
    expect(ok(sig, body, "1766059200", 1766059200 + 3600)).toBe(false);
    expect(verifyWebhookSignature("other", { timestamp: "1766059200", signature: sig }, body, { nowSec: 1766059200 })).toBe(false);
  });
});

describe("private address blocking", () => {
  it.each([
    "127.0.0.1",
    "127.8.9.10",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.10",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::",
    "::1",
    "fe80::1",
    "fe80::1%eth0",
    "fc00::1",
    "fd12:3456:789a::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:10.0.0.1",
    "64:ff9b::a00:1",
    "2002:a00:1::",
    "ff02::1",
    "not-an-ip",
  ])("blocks %s", (ip) => expect(isPrivateAddress(ip)).toBe(true));

  it.each(["8.8.8.8", "1.1.1.1", "93.184.215.14", "172.32.0.1", "100.128.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8", "2002:808:808::"])(
    "allows %s",
    (ip) => expect(isPrivateAddress(ip)).toBe(false),
  );

  it("refuses private, local and non-http URLs", async () => {
    for (const u of [
      "http://127.0.0.1/hook",
      "http://localhost:3000/hook",
      "https://[::1]/hook",
      "http://[::ffff:127.0.0.1]/",
      "http://169.254.169.254/latest/meta-data",
      "http://10.0.0.5:8080/",
      "http://2130706433/", // 127.0.0.1 as a number
      "ftp://example.com/",
      "file:///etc/passwd",
      "not a url",
      "https://user:pw@example.com/",
    ])
      await expect(assertPublicUrl(u, { allowPrivate: false }), u).rejects.toThrow();
  });

  it("accepts a public IP literal without DNS, and anything when private targets are allowed", async () => {
    await expect(assertPublicUrl("https://93.184.215.14/hook", { allowPrivate: false })).resolves.toBeInstanceOf(URL);
    await expect(assertPublicUrl("http://127.0.0.1/hook", { allowPrivate: true })).resolves.toBeInstanceOf(URL);
  });

  it("re-checks addresses at connect time (DNS rebinding)", async () => {
    const err = await new Promise<NodeJS.ErrnoException | null>((resolve) =>
      guardedLookup(false)("localhost", {}, (e) => resolve(e)),
    );
    expect(err?.code).toBe("EBLOCKED");
    const ok = await new Promise<NodeJS.ErrnoException | null>((resolve) =>
      guardedLookup(true)("localhost", {}, (e) => resolve(e)),
    );
    expect(ok).toBeNull();
  });

  describe("against a local receiver", () => {
    let server: http.Server;
    let port = 0;
    let hits = 0;
    beforeAll(async () => {
      server = http.createServer((_req, res) => {
        hits++;
        res.end("ok");
      });
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      port = (server.address() as AddressInfo).port;
    });
    afterAll(() => new Promise<void>((r) => server.close(() => r())));

    it("never connects when the host is private", async () => {
      await expect(assertPublicUrl(`http://localhost:${port}/`, { allowPrivate: false })).rejects.toThrow();
      // a request using the guarded lookup fails before connecting
      const res = await new Promise<string>((resolve) => {
        const req = http.request(
          { host: "localhost", port, path: "/", lookup: guardedLookup(false) as unknown as http.RequestOptions["lookup"] },
          () => resolve("connected"),
        );
        req.on("error", (e: NodeJS.ErrnoException) => resolve(e.code ?? "error"));
        req.end();
      });
      expect(res).toBe("EBLOCKED");
      expect(hits).toBe(0);
    });
  });
});

describe("whatsapp", () => {
  it("builds E.164 digits from the country code and phone", () => {
    expect(whatsappRecipient("+91", "98765 43210")).toBe("919876543210");
    expect(whatsappRecipient("+91", "098765-43210")).toBe("919876543210");
    expect(whatsappRecipient("+91", "+1 (415) 555-0100")).toBe("14155550100");
    expect(whatsappRecipient("+44", "0044 7700 900123")).toBe("447700900123");
    expect(whatsappRecipient("+91", "")).toBeNull();
    expect(whatsappRecipient("+91", null)).toBeNull();
    expect(whatsappRecipient("+91", "12")).toBeNull();
  });

  it("sends a template message with the title and body as parameters", () => {
    const m = buildWhatsappMessage("919876543210", { templateName: "task_update", templateLang: "en_US" }, "New task", "Line 1\n\nLine\t2");
    expect(m.to).toBe("919876543210");
    expect(m.template.name).toBe("task_update");
    expect(m.template.language.code).toBe("en_US");
    expect(m.template.components[0].parameters).toEqual([
      { type: "text", text: "New task" },
      { type: "text", text: "Line 1 Line 2" },
    ]);
    expect(templateText("   ", 10)).toBe("-");
    expect(templateText("abcdefghijkl", 5)).toBe("abcde");
  });
});

describe("email", () => {
  it("is skipped until SMTP is configured", () => {
    expect(smtpConfig({})).toBeNull();
    expect(smtpConfig({ SMTP_HOST: "smtp.example.com" })).toBeNull();
    expect(smtpConfig({ SMTP_HOST: "smtp.example.com", SMTP_FROM: "Tasks <t@example.com>" })).toMatchObject({ port: 587, secure: false });
    expect(smtpConfig({ SMTP_HOST: "h", SMTP_FROM: "f", SMTP_SECURE: "true" })).toMatchObject({ port: 465, secure: true });
  });

  it("renders escaped HTML and plain text with an Open task link", () => {
    const r = renderEmail(
      { title: "New task · T-7 <Fix> & ship", body: "by Asha\nsecond line", url: "https://tasks.example.com/tasks/my?task=7", taskId: "x" },
      "Team Tasks",
    );
    expect(r.subject).toBe("New task · T-7 <Fix> & ship");
    expect(r.html).toContain("T-7 &lt;Fix&gt; &amp; ship");
    expect(r.html).not.toContain("<Fix>");
    expect(r.html).toContain("by Asha<br>second line");
    expect(r.html).toContain('href="https://tasks.example.com/tasks/my?task=7"');
    expect(r.html).toContain(">Open task<");
    expect(r.text).toContain("Open task: https://tasks.example.com/tasks/my?task=7");
  });

  it("drops non-http links and renders report tables", () => {
    const r = renderEmail({
      title: "Daily report",
      body: "Summary",
      url: "javascript:alert(1)",
      table: { headers: ["Person", "Overdue"], rows: [["<b>Ben</b>", "3"]] },
    });
    expect(r.html).not.toContain("javascript:");
    expect(r.html).toContain("&lt;b&gt;Ben&lt;/b&gt;");
    expect(r.text).toContain("<b>Ben</b> | 3");
  });
});

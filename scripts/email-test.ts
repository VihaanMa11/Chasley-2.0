/**
 * Send one test email with the SMTP settings in .env, to check them.
 *
 *   npm run email:test -- you@example.com
 *
 * Logs in to the mail server first, so a wrong password or server shows up clearly.
 * Never prints the password.
 */
import nodemailer from "nodemailer";
import { renderEmail, smtpConfig } from "@/server/channels/email";
import { appName } from "@/server/channels/types";

/** The mail server's own words, on one line, without the password. */
function describe(e: unknown, pass?: string): string {
  const err = e as { code?: string; responseCode?: number; response?: string; message?: string };
  let text = [err.code, err.responseCode, err.response ?? err.message].filter(Boolean).join(" ");
  text = text.replace(/\s+/g, " ").trim();
  if (pass) text = text.split(pass).join("[password]");
  return text.slice(0, 300) || "unknown error";
}

const HINTS: [RegExp, string][] = [
  [/EAUTH|535|534|Username and Password not accepted|Authentication/i, "The mail server refused the login. Check SMTP_USER and SMTP_PASS (Cloudflare: user api_token and an API token with Email Sending: Edit; Gmail and Zoho: an app password, not your normal one)."],
  [/verified|5\.7\.1|EENVELOPE/i, "The server refused that recipient. On Cloudflare's free Workers plan, mail only goes to verified destination addresses (Email Service → Email Routing → Destination addresses), or upgrade to Workers Paid to send to anyone."],
  [/ECONNREFUSED|ETIMEDOUT|ESOCKET|ECONNECTION|EDNS|ENOTFOUND/i, "Couldn't reach the mail server. Check SMTP_HOST and SMTP_PORT, and that this server may connect out on that port."],
  [/wrong version number|SSL routines|EPROTO/i, "Port and SMTP_SECURE don't match: use port 587 with SMTP_SECURE=false, or port 465 with SMTP_SECURE=true."],
  [/550|553|554|sender|from address|not owned|not allowed to send/i, "The server won't send from SMTP_FROM. Use the address you log in with, or one your provider has verified."],
];

async function main() {
  const to = process.argv[2]?.trim();
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    console.error("Usage: npm run email:test -- you@example.com");
    return 2;
  }
  const cfg = smtpConfig();
  if (!cfg) {
    console.error("Email is not set up. Fill in SMTP_HOST and SMTP_FROM (and usually SMTP_USER and SMTP_PASS) in .env.");
    return 1;
  }
  if (cfg.user && !cfg.pass?.trim()) {
    console.error(`SMTP_PASS is empty in .env. Add the password for ${cfg.user}${cfg.host.endsWith("cloudflare.net") ? " (a Cloudflare API token with Email Sending: Edit)" : ""}.`);
    return 1;
  }
  console.log(`Mail server ${cfg.host}:${cfg.port} (${cfg.secure ? "SSL" : "STARTTLS"}), logging in as ${cfg.user ?? "(no login)"}…`);

  const transport = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  try {
    await transport.verify();
    console.log("Logged in.");
    const base = process.env.APP_URL?.trim() ?? "";
    const { subject, text, html } = renderEmail({
      title: `Test email from ${appName()}`,
      body: "If you can read this, email notifications are working.\n\nTask updates, reminders, the morning summary and the daily report will arrive like this.",
      url: base,
      linkLabel: `Open ${appName()}`,
    });
    const info = await transport.sendMail({ from: cfg.from, to, subject, text, html });
    const rejected = (info.rejected ?? []).length;
    if (rejected) {
      console.error(`Not sent: the server rejected the address (${describe({ response: info.response }, cfg.pass)}).`);
      return 1;
    }
    console.log(`Sent from ${cfg.from}: the mail server accepted it (${describe({ response: info.response }, cfg.pass)}).`);
    console.log("Check the inbox, and the spam folder if it isn't there in a minute.");
    return 0;
  } catch (e) {
    const what = describe(e, cfg.pass);
    console.error(`Not sent: ${what}`);
    const hint = HINTS.find(([re]) => re.test(what));
    if (hint) console.error(hint[1]);
    return 1;
  } finally {
    transport.close();
  }
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error("Unexpected error:", e instanceof Error ? e.name : "error");
    process.exit(1);
  },
);

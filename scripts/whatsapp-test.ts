/**
 * Send one WhatsApp text through XpertApi, to check the settings in .env.
 *
 *   npm run whatsapp:test -- 91XXXXXXXXXX ["message"]
 *
 * The number is the country code followed by the phone number, digits only (91 for India).
 * Prints whether it went; never prints the API key.
 */
import { appName } from "@/server/channels/types";
import { xpertApiConfig, xpertApiNumber, xpertApiSendText } from "@/server/channels/xpertapi";

async function main() {
  const [rawNumber, ...words] = process.argv.slice(2);
  if (!rawNumber) {
    console.error("Usage: npm run whatsapp:test -- 91XXXXXXXXXX [\"message\"]");
    return 2;
  }
  const number = xpertApiNumber(rawNumber);
  if (!number) {
    console.error("That number doesn't look right. Use the country code and number, digits only, e.g. 919876543210.");
    return 2;
  }
  const cfg = xpertApiConfig();
  if (!cfg) {
    const missing = ["XPERTAPI_USER_ID", "XPERTAPI_SESSION", "XPERTAPI_API_KEY"].filter((k) => !process.env[k]?.trim());
    console.error(
      missing.length
        ? `XpertApi is not set up. Fill in ${missing.join(", ")} in .env.`
        : "XPERTAPI_BASE_URL must be an https:// address.",
    );
    return 1;
  }

  const message = words.join(" ").trim() || `Test message from ${appName()}. If you can read this, WhatsApp messages are working.`;
  const masked = `${number.slice(0, -4).replace(/\d/g, "•")}${number.slice(-4)}`;
  console.log(`Sending a WhatsApp text to ${masked} through session "${cfg.session}"…`);

  const r = await xpertApiSendText(cfg, number, message);
  if (r.status === "sent") {
    console.log("Sent: XpertApi accepted the message.");
    return 0;
  }
  console.error(`Not sent: ${r.status === "skipped" ? r.reason : r.error}`);
  return 1;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error("Unexpected error:", e instanceof Error ? e.name : "error");
    process.exit(1);
  },
);

/**
 * Send one WhatsApp text or file through XpertApi, to check the settings in .env.
 *
 *   npm run whatsapp:test -- 91XXXXXXXXXX ["message"]
 *   npm run whatsapp:test -- 91XXXXXXXXXX --file ./report.pdf ["caption"]
 *
 * The number is the country code followed by the phone number, digits only (91 for India).
 * Prints whether it went; never prints the API key.
 */
import { readFile, stat } from "node:fs/promises";
import { basename, extname } from "node:path";
import { appName } from "@/server/channels/types";
import {
  WHATSAPP_FILE_MAX_BYTES,
  xpertApiConfig,
  xpertApiFileAction,
  xpertApiNumber,
  xpertApiSendFile,
  xpertApiSendText,
} from "@/server/channels/xpertapi";

const TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".txt": "text/plain",
  ".csv": "text/csv",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".zip": "application/zip",
};

async function main() {
  const args = process.argv.slice(2);
  const fi = args.indexOf("--file");
  const filePath = fi >= 0 ? args[fi + 1] : undefined;
  if (fi >= 0) args.splice(fi, 2);
  const [rawNumber, ...words] = args;
  if (!rawNumber || (fi >= 0 && !filePath)) {
    console.error("Usage: npm run whatsapp:test -- 91XXXXXXXXXX [\"message\"]");
    console.error("       npm run whatsapp:test -- 91XXXXXXXXXX --file ./report.pdf [\"caption\"]");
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

  const masked = `${number.slice(0, -4).replace(/\d/g, "•")}${number.slice(-4)}`;
  let r;
  if (filePath) {
    const info = await stat(filePath).catch(() => null);
    if (!info?.isFile()) {
      console.error(`No file at ${filePath}.`);
      return 2;
    }
    if (info.size > WHATSAPP_FILE_MAX_BYTES) {
      console.error("That file is larger than WhatsApp allows (100 MB).");
      return 2;
    }
    const data = new Uint8Array(await readFile(filePath));
    const file = { data, filename: basename(filePath), mimeType: TYPES[extname(filePath).toLowerCase()] ?? "application/octet-stream" };
    const caption = words.join(" ").trim() || `Test file from ${appName()}.`;
    const kb = Math.max(1, Math.round(data.byteLength / 1024));
    console.log(`Sending ${file.filename} (${kb} KB, ${xpertApiFileAction(file)}) to ${masked} through session "${cfg.session}"…`);
    r = await xpertApiSendFile(cfg, number, file, caption);
  } else {
    const message = words.join(" ").trim() || `Test message from ${appName()}. If you can read this, WhatsApp messages are working.`;
    console.log(`Sending a WhatsApp text to ${masked} through session "${cfg.session}"…`);
    r = await xpertApiSendText(cfg, number, message);
  }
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

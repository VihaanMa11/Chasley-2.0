// Starts a logged-in Chromium with a loopback DevTools port so rea can inspect our app.
//   node tests/e2e/rea-browser.mjs            → keeps running until Ctrl+C
// Writes the DevTools endpoint to tests/e2e/out/rea/endpoint.txt
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PORT = Number(process.env.CDP_PORT ?? 9334);
const creds = JSON.parse(readFileSync("tests/e2e/.credentials.json", "utf8"));
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? `${process.env.HOME}/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome`,
  args: ["--no-sandbox", `--remote-debugging-port=${PORT}`, "--remote-debugging-address=127.0.0.1"],
});
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await page.goto(`${BASE}/login`);
await page.getByLabel("Email").fill(creds.email);
await page.getByLabel("Password").fill(creds.password);
await page.getByRole("button", { name: "Sign in" }).click();
await page.waitForURL(/\/dashboard/);
writeFileSync("tests/e2e/out/rea/endpoint.txt", `http://127.0.0.1:${PORT}\n`);
console.log(`ready on http://127.0.0.1:${PORT}`);
// Navigate on request: write a URL path to tests/e2e/out/rea/goto.txt
let last = "";
setInterval(async () => {
  try {
    const want = readFileSync("tests/e2e/out/rea/goto.txt", "utf8").trim();
    if (want && want !== last) {
      last = want;
      await page.goto(`${BASE}${want}`, { waitUntil: "load" }).catch((e) => console.error(String(e)));
      writeFileSync("tests/e2e/out/rea/at.txt", want);
    }
  } catch {}
}, 300);
process.on("SIGTERM", async () => { await browser.close(); process.exit(0); });

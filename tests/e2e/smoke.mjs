// End-to-end smoke test against a running dev server.
//   node tests/e2e/smoke.mjs            (BASE_URL defaults to http://localhost:3000)
// Creates the workspace on first run, then exercises the main task flows and saves
// screenshots to tests/e2e/out/. Test credentials live in tests/e2e/.credentials.json
// (git-ignored) and are only for a local development database.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const OUT = path.resolve("tests/e2e/out");
const CRED = path.resolve("tests/e2e/.credentials.json");
mkdirSync(OUT, { recursive: true });

const creds = existsSync(CRED)
  ? JSON.parse(readFileSync(CRED, "utf8"))
  : { email: "admin@example.test", password: randomBytes(12).toString("base64url") };
if (!existsSync(CRED)) writeFileSync(CRED, JSON.stringify(creds, null, 2));

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? `${process.env.HOME}/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome`,
  args: ["--no-sandbox", ...(process.env.CDP_PORT ? [`--remote-debugging-port=${process.env.CDP_PORT}`] : [])],
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));
const shot = (name) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false, caret: "initial" });
const step = (s) => console.log(`• ${s}`);
const RUN = Date.now().toString(36).slice(-4);
const T1 = `Send GST invoice copies to accounts ${RUN}`;
const T2 = `Daily cash register check ${RUN}`;

async function pickOption(triggerLabel, optionText) {
  await page.getByLabel(triggerLabel, { exact: true }).click();
  await page.getByRole("option", { name: new RegExp(optionText) }).first().click();
  await page.keyboard.press("Escape");
}

try {
  step("open app");
  await page.goto(`${BASE}/setup`);
  if (page.url().includes("/setup")) {
    step("first-run setup");
    await page.getByLabel("Company name").fill("Acme Test Pvt Ltd");
    await page.getByLabel("First name").fill("Asha");
    await page.getByLabel("Last name").fill("Admin");
    await page.getByLabel("Email").fill(creds.email);
    await page.getByLabel("Password").fill(creds.password);
    await shot("01-setup");
    await page.getByRole("button", { name: "Create workspace" }).click();
  } else {
    step("sign in");
    await page.goto(`${BASE}/login`);
    await page.getByLabel("Email").fill(creds.email);
    await page.getByLabel("Password").fill(creds.password);
    await page.getByRole("button", { name: "Sign in" }).click();
  }
  await page.waitForURL(/\/dashboard/);

  step("create a one-off task");
  await page.getByRole("button", { name: "Create task" }).click();
  await page.getByLabel("Title *").fill(T1);
  await pickOption("Assign to *", "Asha");
  await page.getByRole("radio", { name: "Medium" }).click();
  await page.getByRole("button", { name: /Checklist/ }).click();
  const item = page.getByLabel("New checklist item");
  await item.fill("Download invoices");
  await item.press("Enter");
  await item.fill("Email accounts team");
  await item.press("Enter");
  await shot("02-create-task");
  await page.getByRole("button", { name: "Assign task" }).click();
  await page.getByText(/Task T-\d+ created/).waitFor();

  step("create a repeating task");
  await page.getByRole("button", { name: "Create task" }).click();
  await page.getByLabel("Title *").fill(T2);
  await pickOption("Assign to *", "Asha");
  await page.getByRole("button", { name: /^Repeat/ }).click();
  await page.getByLabel("Repeat", { exact: true }).selectOption("daily");
  await page.getByRole("button", { name: /^Reminders/ }).click();
  await shot("03-repeat-task");
  await page.getByRole("button", { name: "Assign task" }).click();
  await page.getByText(/Task T-\d+ created/).waitFor();

  step("my tasks list");
  await page.goto(`${BASE}/tasks/my`);
  await page.getByText(T1).waitFor();
  await shot("04-my-tasks");

  step("open drawer, start, comment, complete");
  await page.getByText(T1).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("button", { name: "Start" }).click();
  await page.getByText("Marked in progress").waitFor();
  await drawer.getByLabel("Comment").fill("Invoices downloaded, sending now.");
  await drawer.getByRole("button", { name: "Post update" }).click();
  await page.getByText("Comment added").waitFor();
  await drawer.getByLabel(/Download invoices/).check();
  await drawer.getByRole("button", { name: "Complete", exact: true }).click();
  await page.getByText("Marked completed").waitFor();
  await shot("05-task-drawer");
  await page.keyboard.press("Escape");

  step("kanban and calendar");
  await page.goto(`${BASE}/tasks/my?layout=kanban`);
  await page.getByRole("region", { name: "Pending" }).waitFor();
  await shot("06-kanban");
  await page.goto(`${BASE}/tasks/my?layout=calendar`);
  await page.getByRole("button", { name: "Today" }).waitFor();
  await shot("07-calendar");

  step("search");
  await page.getByRole("button", { name: /Search tasks or jump to/ }).click();
  await page.getByPlaceholder(/Task title or number/).fill(RUN);
  await page.getByRole("option", { name: new RegExp(T2) }).waitFor();
  await shot("08-search");
  await page.keyboard.press("Escape");

  console.log(errors.length ? `\nConsole errors:\n${errors.join("\n")}` : "\nNo console errors.");
  console.log("PASS");
} catch (e) {
  await shot("zz-failure").catch(() => {});
  console.error("FAIL:", e.message);
  if (errors.length) console.error(`Console errors:\n${errors.join("\n")}`);
  process.exitCode = 1;
} finally {
  if (!process.env.KEEP_OPEN) await browser.close();
}

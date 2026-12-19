// Uses rea (github.com/morluto/rea) to inspect every screen of OUR app in a logged-in browser:
// console errors/warnings, failed network requests, unlabeled controls in the accessibility
// tree, DOM size, and a screenshot per page.
//   1. node tests/e2e/rea-browser.mjs &      (logged-in Chromium with a loopback DevTools port)
//   2. node tests/e2e/rea-audit.mjs           (writes tests/e2e/out/rea/report.md + screenshots)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";

const REA = process.env.REA_BIN ?? "/root/Chasely.2/tools/rea/node_modules/.bin/rea";
const OUT = "tests/e2e/out/rea";
const EP = readFileSync(`${OUT}/endpoint.txt`, "utf8").trim();
mkdirSync(`${OUT}/shots`, { recursive: true });

const ALL_ROUTES = [
  "/dashboard",
  "/dashboard?view=charts",
  "/tasks/my",
  "/tasks/my?layout=kanban",
  "/tasks/my?layout=calendar",
  "/tasks/delegated",
  "/tasks/subscribed",
  "/tasks/all",
  "/tasks/deleted",
  "/tasks/templates",
  "/tasks/activities",
  "/tasks/holidays",
  "/groups",
  "/links",
  "/ideas",
  "/notices",
  "/notifications",
  "/team",
  "/profile",
  "/settings",
  "/settings/categories",
  "/settings/tags",
  "/settings/notifications",
  "/settings/roles",
  "/settings/integrations",
  "/settings/import-export",
];
// optional: node tests/e2e/rea-audit.mjs /route1 /route2   (checks only those, writes report-partial.md)
const ROUTES = process.argv.length > 2 ? process.argv.slice(2) : ALL_ROUTES;
const REPORT = process.argv.length > 2 ? `${OUT}/report-partial.md` : `${OUT}/report.md`;
const INTERACTIVE = new Set(["button", "link", "textbox", "combobox", "checkbox", "switch", "tab", "radio", "menuitem", "searchbox", "spinbutton", "slider"]);
const env = { ...process.env, NO_UPDATE_NOTIFIER: "1" };
const rea = (args) => JSON.parse(execFileSync(REA, [...args, "--json"], { env, maxBuffer: 256 * 1024 * 1024 }).toString());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function goto(route) {
  writeFileSync(`${OUT}/goto.txt`, route);
  for (let i = 0; i < 200; i++) {
    if (existsSync(`${OUT}/at.txt`) && readFileSync(`${OUT}/at.txt`, "utf8") === route) return;
    await sleep(100);
  }
  throw new Error(`navigation to ${route} timed out`);
}

const rows = [];
for (const route of ROUTES) {
  await goto(route);
  await sleep(900); // let React hydrate
  const target = rea(["list-browser-targets", EP]).normalized_result.targets.find((t) => t.type === "page");
  const ev = rea([
    "inspect-web-page", EP, target.target_id,
    "--include-console-text", "--include-accessibility-text",
    "--observation-ms", "1200", "--detail", "complete",
  ]).normalized_result;
  const consoleIssues = (ev.console?.events ?? [])
    .filter((e) => e.type === "error" || e.type === "warning")
    .map((e) => (e.text_capture?.values ?? []).map((v) => v.text).join(" ").slice(0, 200));
  const failed = (ev.network?.requests ?? []).filter((r) => (r.response?.status ?? 0) >= 400).map((r) => `${r.response.status} ${r.url}`);
  const unlabeled = (ev.accessibility?.nodes ?? [])
    .filter((n) => !n.ignored && INTERACTIVE.has(n.role) && !(n.name ?? "").trim())
    .map((n) => n.role);
  const shot = rea(["capture-web-screenshot", EP, target.target_id]).normalized_result.artifact;
  const file = `${OUT}/shots/${route.replace(/[/?=&]+/g, "_").replace(/^_/, "")}.png`;
  writeFileSync(file, Buffer.from(shot.data_base64, "base64"));
  rows.push({
    route,
    title: ev.target?.title ?? "",
    dom: ev.dom?.total_nodes ?? 0,
    a11y: ev.accessibility?.total_nodes ?? 0,
    unlabeled,
    consoleIssues,
    failed,
    file,
  });
  console.log(`${route}: dom=${ev.dom?.total_nodes} console=${consoleIssues.length} failed=${failed.length} unlabeled=${unlabeled.length}`);
}

const lines = [
  "# rea audit of the app",
  "",
  `Inspected ${rows.length} screens through rea ${execFileSync(REA, ["--version"], { env }).toString().trim()} (CDP, logged in as admin).`,
  "",
  "| Screen | Title | DOM nodes | Console errors/warnings | Failed requests | Unlabeled controls |",
  "|---|---|---|---|---|---|",
  ...rows.map((r) => `| \`${r.route}\` | ${r.title} | ${r.dom} | ${r.consoleIssues.length} | ${r.failed.length} | ${r.unlabeled.length ? r.unlabeled.join(", ") : 0} |`),
  "",
  ...rows.filter((r) => r.consoleIssues.length || r.failed.length).flatMap((r) => [`## ${r.route}`, ...r.consoleIssues.map((c) => `- console: ${c}`), ...r.failed.map((f) => `- request: ${f}`), ""]),
];
writeFileSync(REPORT, lines.join("\n"));
console.log(`\nreport: ${REPORT}`);

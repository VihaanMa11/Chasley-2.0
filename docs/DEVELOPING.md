# Developing Team Tasks

A self-hosted task delegation app: Next.js 16 (App Router) + PostgreSQL 17 + Drizzle ORM, plus a
Node worker for repeating tasks, reminders and outgoing notifications.

## Run it locally

```bash
docker run -d --name tasksapp-dev-db -e POSTGRES_USER=tasks -e POSTGRES_PASSWORD=tasks_dev_pw \
  -e POSTGRES_DB=tasks -p 127.0.0.1:54329:5432 postgres:17-alpine   # once
npm install
npm run db:migrate         # apply drizzle/*.sql
npm run dev                # http://localhost:3000 (first visit → /setup)
npm run worker             # background jobs (separate terminal)
npm run seed:demo          # optional, empty database only: a demo workspace instead of /setup
npm run whatsapp:test -- 91XXXXXXXXXX   # sends one WhatsApp text through XpertApi (needs XPERTAPI_* in .env)
npm run whatsapp:test -- 91XXXXXXXXXX --file ./a.pdf "caption"   # sends one file instead
npm run email:test -- you@example.com    # logs in to the SMTP server and sends one test email (needs SMTP_* in .env)
npm test                   # unit tests (vitest)
node tests/e2e/smoke.mjs   # browser smoke test against the dev server
```

`.env` holds local settings; `.env.example` documents all of them.

## Layout

| Path | What lives there |
|---|---|
| `src/db/schema.ts` | The whole data model (Drizzle). Change it, then `npm run db:generate` to add a migration in `drizzle/`. |
| `src/lib/` | Shared, framework-free code: types, permissions, settings defaults, recurrence rules, time zones, validation (zod). Safe to import from the worker. |
| `src/lib/current.ts` | `requireCurrent()` – the signed-in user, workspace, role, effective permissions and team. Server-only. |
| `src/server/` | Business logic ("services"). Plain async functions taking an `Actor` (see `actor.ts`). **No Next.js imports here**, so the worker and the public API can reuse them. |
| `src/app/(auth)` | Login and first-run setup. |
| `src/app/(app)` | Everything behind sign-in. `layout.tsx` loads the workspace context and renders the shell. |
| `src/app/api` | Route handlers: uploads, files, notifications poll, exports, public API. |
| `src/components/ui` | shadcn/ui primitives (Radix). `checkbox.tsx` and `switch.tsx` are native replacements with the same API. |
| `src/components/` | App components: shell, tasks (form, drawer, list, kanban, calendar), multi-select, native-select, user-avatar. |
| `src/server/jobs/`, `src/server/channels/` | Worker jobs (recurrence, reminders, digest, daily report, deliveries, housekeeping) and senders (email, WhatsApp, push, webhook with private-address blocking). |
| `src/app/api/v1` | Public REST API (API keys from Settings → Integrations). Documented in `docs/API.md`. |
| `worker/` | The background worker: `npm run worker` (loop) or `npm run worker -- --once`. Single instance via a Postgres advisory lock. |
| `tests/` | Vitest tests (some use the dev DB in a throwaway workspace and skip without one); `tests/e2e/` browser checks (playwright-core). |

## Checks before shipping a change

```bash
npm run typecheck && npx eslint src tests worker && npm test
node tests/e2e/smoke.mjs                  # needs the dev server on :3000
node tests/e2e/rea-browser.mjs &          # logged-in Chromium for rea on 127.0.0.1:9334 ...
node tests/e2e/rea-audit.mjs              # ... then rea inspects every screen → tests/e2e/out/rea/report.md
```

`rea` (github.com/morluto/rea) is installed under `../tools/rea`. Here it is used only to inspect this app's
own pages (console, network, accessibility tree, screenshots); it is not a source of code.

## Patterns to follow

**Pages** are server components. Start with `const cur = await requireCurrent();`, check permissions with
`can(cur, "key")` / `scopeOf(cur, "key")` (`src/lib/permissions.ts`), query with Drizzle, and pass plain
data to client components. Always filter by `cur.workspaceId`. Use `notFound()` when a page is not allowed.

**Mutations** are server actions in an `actions.ts` next to the page (`"use server"`). Each one:
```ts
export async function doThingAction(input: unknown) {
  return run(async () => {                 // src/lib/action.ts → { ok, data } | { ok:false, error }
    const cur = await requireCurrent();
    const data = schema.parse(input);      // zod; never trust client input
    if (!can(cur, "perm.key")) throw new ActionError("You can't do that.", "forbidden");
    await someService(cur, data);          // or a direct, workspace-scoped Drizzle query
    revalidatePath("/the/page");           // or revalidatePath("/", "layout") if shared data changed
    return null;
  });
}
```
Client components call it, then `toast.error(res.error)` or `toast.success(...)` (sonner).

**Client data**: `useWorkspace()` (`src/components/workspace-context.tsx`) gives `me`, `members`,
`categories`, `tags`, `groups`, `perms`, `settings`, `workspace.timezone` without extra queries.
`useTaskDialog()` opens the create/edit task dialog (`openCreate(initialValues)`) or a task's drawer
(`openTask(seqNo)`). Any page can show a task via `?task=<number>`.

**Times**: store `timestamptz` (UTC). Interpret and display in the **workspace time zone**
(`cur.timezone` / `useWorkspace().workspace.timezone`) with helpers in `src/lib/time.ts` (`zonedToUtc`,
`rangeFor`, `fmtDate`, `fmtDateTime`, `relative`). Date-only values (holidays, series dates) are
`'YYYY-MM-DD'` strings.

**Task status**: stored status is `pending | in_progress | completed`. *Overdue* is derived: not completed
and due < now. List tabs partition tasks into overdue / pending / in progress / completed
(`statusCond()` in `src/server/tasks.ts`). *In time* = completed at or before due; *delayed* = after.

**Notifications**: call `emitTaskEvent()` / `notifyUser()` (`src/server/notify.ts`). They write in-app
notifications and queue external deliveries in the `deliveries` table; the worker sends them.

**UI**: Tailwind v4 + shadcn. Brand and status colours are CSS variables in `src/app/globals.css`
(`bg-primary`, `text-st-overdue`, `bg-st-done`, …). Reuse `StatusBadge`, `PriorityLabel`, `CategoryDot`
(`src/components/tasks/status.tsx`), `UserAvatar`, `MultiSelect`, `NativeSelect`. Page header pattern:
`<h1 className="text-xl font-semibold tracking-tight">` + one-line muted description. Empty states are a
dashed box with an icon and one sentence. Keep copy short, plain and our own.

**Security**: every query is scoped to the workspace; permission checks happen on the server (UI hiding
is only cosmetic); passwords only via `src/lib/auth/password.ts`; never log secrets.

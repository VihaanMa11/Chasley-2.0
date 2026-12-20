# Public API and webhooks

A small REST API for creating and updating tasks from other systems, plus signed webhooks that
tell other systems when tasks change.

- Base URL: `https://<your-server>/api/v1`
- Requests and responses are JSON (UTF-8).
- Dates without a time (`dueDate`, `dueFrom`, …) are `YYYY-MM-DD` in the **workspace time zone**.
  Timestamps in responses are ISO 8601 in UTC (`2026-12-18T12:30:00.000Z`).

## Authentication

Create a key under **Settings → Integrations → API keys**. The full key is shown once; the server
stores only its SHA-256 hash. Send it as a bearer token:

```bash
export TASKS_URL=https://tasks.example.com
export TASKS_KEY=tt_...            # your key
curl -H "Authorization: Bearer $TASKS_KEY" "$TASKS_URL/api/v1/tasks"
```

A key acts **as the person who created it**, with that person's role and permissions: it sees
the tasks they can see and can change what they can change. If that person is removed or
disabled, the key stops working (403). Revoke a key in the same settings page.

## Limits

120 requests per minute per key (sliding window). Every response carries:

| Header | Meaning |
|---|---|
| `X-RateLimit-Limit` | 120 |
| `X-RateLimit-Remaining` | requests left in the current window |
| `X-RateLimit-Reset` | unix time (seconds) when the oldest request leaves the window |

Over the limit you get `429` with a `Retry-After` header (seconds).
Request bodies are limited to 256 KB.

## Errors

Errors use the HTTP status code and a JSON body:

```json
{ "error": { "code": "invalid", "message": "Some fields are missing or invalid.",
             "details": [{ "field": "assignees", "message": "Choose who the task is for" }] } }
```

| Status | `code` | When |
|---|---|---|
| 400 | `bad_request` | the body is not valid JSON |
| 401 | `unauthorized` | missing, unknown or revoked key |
| 403 | `forbidden` | the key's owner may not do this (e.g. edit someone else's task, create sub tasks) or is no longer an active member |
| 404 | `not_found` | no such task, or the key's owner can't see it |
| 413 | `too_large` | body over 256 KB |
| 422 | `invalid` | validation failed; `details` lists the fields. Unknown fields are rejected too |
| 429 | `rate_limited` | over 120 requests per minute |
| 500 | `server_error` | something went wrong on our side |

## The task object

```json
{
  "id": "6f1c0c7e-…",
  "number": "T-186",
  "seqNo": 186,
  "title": "Send the March invoice",
  "description": null,
  "status": "pending",
  "overdue": false,
  "priority": "high",
  "frequency": "once",
  "dueAt": "2026-12-19T12:30:00.000Z",
  "startedAt": null,
  "completedAt": null,
  "createdAt": "2026-12-18T10:58:30.000Z",
  "updatedAt": "2026-12-18T10:58:30.000Z",
  "category": { "id": "…", "name": "Accounts" },
  "assignee": { "id": "…", "name": "Meera Shah", "email": "meera@example.com" },
  "assigner": { "id": "…", "name": "Asha Rao", "email": "asha@example.com" },
  "groupId": null,
  "parentTaskId": null,
  "url": "https://tasks.example.com/tasks/my?task=186"
}
```

- `status` is the stored status: `pending`, `in_progress` or `completed`.
- `overdue` is `true` when the task is not completed and `dueAt` has passed (overdue is derived,
  not stored).
- `frequency` is `once` for one-off tasks, or the repeat kind (`daily`, `weekly`, `monthly`,
  `yearly`, `periodic`, `custom`) for occurrences of a repeating task.
- Task numbers can be written `186` or `T-186` anywhere the API takes one.

## Endpoints

### List tasks — `GET /api/v1/tasks`

Tasks the key's owner can see (deleted tasks excluded), oldest due first.

| Query parameter | Values |
|---|---|
| `status` | `overdue` (open and past due), `pending`, `in_progress` (both: not yet due), `completed` |
| `assignee` | email of a member |
| `dueFrom`, `dueTo` | `YYYY-MM-DD`, inclusive, workspace time zone |
| `limit` | 1–200, default 50 |
| `offset` | default 0 |

```bash
curl -H "Authorization: Bearer $TASKS_KEY" \
  "$TASKS_URL/api/v1/tasks?status=overdue&assignee=meera@example.com&limit=100"

curl -H "Authorization: Bearer $TASKS_KEY" \
  "$TASKS_URL/api/v1/tasks?dueFrom=2026-12-01&dueTo=2026-12-31&offset=50"
```

```json
{ "data": [ { "number": "T-123", "...": "…" } ],
  "pagination": { "limit": 100, "offset": 0, "total": 32 } }
```

### Create a task — `POST /api/v1/tasks`

The same fields as the create form. One task is created **per assignee**; the response lists them
all (`201`).

| Field | Type | Notes |
|---|---|---|
| `title` | string, required | up to 300 characters |
| `assignees` | string[], required | emails of active members |
| `description` | string | |
| `dueDate` | `YYYY-MM-DD` | default today, or tomorrow from 17:00 (workspace time); the start date when repeating |
| `dueTime` | `HH:MM` | 24-hour, default `18:00` |
| `priority` | `high` \| `medium` \| `low` | default `high` |
| `watchers` | string[] | emails of members to keep in the loop |
| `category` | string | category name or id |
| `tags` | string[] | tag names or ids |
| `checklist` | string[] | checklist items |
| `reminders` | object[] | `{ "channel": "email"\|"whatsapp"\|"push", "amount": 30, "unit": "minutes"\|"hours"\|"days", "direction": "before"\|"after" }`; default: the workspace's default reminders |
| `repeat` | object | see below |
| `endDate` | `YYYY-MM-DD` | last day of a repeating task |
| `groupId` | uuid | create a group task |
| `parent` | number or `"T-12"` | create a sub task (needs the sub-task permission) |
| `links` | object[] | `{ "name": "Spec", "url": "https://…" }` |

Repeat rules (`skipOffDays` defaults to true: holidays are skipped, and weekly offs for daily
and periodic rules):

```json
{ "kind": "daily" }
{ "kind": "weekly", "weekdays": [1, 3, 5] }                 // ISO weekdays, 1 = Monday
{ "kind": "monthly", "monthDates": [1, 15, 31] }             // 31 = last day in short months
{ "kind": "yearly", "month": 3, "day": 31 }
{ "kind": "periodic", "intervalDays": 10 }
{ "kind": "custom", "every": "week", "interval": 2, "weekdays": [1, 4] }
{ "kind": "custom", "every": "month", "nthWeeks": [2, 5], "weekdays": [6] }   // 2nd and last Saturday
```

```bash
curl -X POST "$TASKS_URL/api/v1/tasks" \
  -H "Authorization: Bearer $TASKS_KEY" -H "Content-Type: application/json" \
  -d '{
    "title": "Send the March invoice",
    "assignees": ["meera@example.com"],
    "dueDate": "2026-12-19", "dueTime": "18:00",
    "priority": "high",
    "category": "Accounts",
    "checklist": ["Check hours", "Export PDF"],
    "links": [{ "name": "Rate card", "url": "https://example.com/rates" }]
  }'

# a weekly task every Monday until the end of March
curl -X POST "$TASKS_URL/api/v1/tasks" \
  -H "Authorization: Bearer $TASKS_KEY" -H "Content-Type: application/json" \
  -d '{ "title": "Weekly stock count", "assignees": ["ben@example.com"],
        "dueDate": "2027-01-04", "dueTime": "11:00",
        "repeat": { "kind": "weekly", "weekdays": [1] }, "endDate": "2027-03-31" }'
```

### Get a task — `GET /api/v1/tasks/{number}`

The task object plus `watchers`, `tags`, `checklist`, `reminders`, `links`, `attachments`
(metadata only), `activity` (status changes and comments, newest first), `subtasks`, `parent`
and `repeat`.

```bash
curl -H "Authorization: Bearer $TASKS_KEY" "$TASKS_URL/api/v1/tasks/T-186"
```

### Change status — `POST /api/v1/tasks/{number}/status`

`{ "status": "pending" | "in_progress" | "completed", "comment": "optional remark" }`.
Returns the updated task. Completing a completed task re-opens nothing; setting `pending` or
`in_progress` on a completed task re-opens it. If the workspace requires a remark to complete,
send `comment`; if it requires an attachment or a photo, complete the task in the app instead
(the API returns `422` with the reason).

```bash
curl -X POST "$TASKS_URL/api/v1/tasks/T-186/status" \
  -H "Authorization: Bearer $TASKS_KEY" -H "Content-Type: application/json" \
  -d '{ "status": "completed", "comment": "Sent to the client" }'
```

### Comment — `POST /api/v1/tasks/{number}/comments`

`{ "comment": "text" }` → `201` with the new comment.

```bash
curl -X POST "$TASKS_URL/api/v1/tasks/186/comments" \
  -H "Authorization: Bearer $TASKS_KEY" -H "Content-Type: application/json" \
  -d '{ "comment": "Waiting for the PO number" }'
```

Changes made through the API notify people exactly like changes made in the app, and fire
webhooks.

## Webhooks

Add a webhook under **Settings → Integrations → Webhooks** with a name, an https URL and the events it
should receive (at least one). The server generates the signing secret and shows it once; you can
generate a new one at any time. The server POSTs one JSON request per event.

Events: `task_created`, `task_edited`, `task_comment`, `task_in_progress`, `task_completed`,
`task_reopened`.

### Request

```http
POST /your/endpoint HTTP/1.1
Content-Type: application/json
User-Agent: Team-Tasks-Webhooks
X-Webhook-Event: task_completed
X-Webhook-Id: 0b5c2d1e-…            (the delivery id; the same on every retry)
X-Webhook-Timestamp: 1766059200     (unix seconds, when this attempt was sent)
X-Webhook-Signature: sha256=5d8f…   (hex HMAC-SHA256 of "<timestamp>.<body>" with your secret)

{
  "event": "task_completed",
  "occurredAt": "2026-12-18T11:02:03.000Z",
  "actor": { "id": "…", "name": "Meera Shah" },
  "comment": "Sent to the client",
  "task": {
    "id": "…", "number": "T-186", "title": "Send the March invoice",
    "status": "completed", "priority": "high", "frequency": "once",
    "dueAt": "2026-12-19T12:30:00.000Z", "assigneeId": "…", "assignerId": "…"
  }
}
```

### Delivery rules

- Any `2xx` response within **10 seconds** counts as delivered. Anything else (other status,
  timeout, connection error) is retried after **1 min, 5 min, 30 min, 2 h and 12 h**; after the
  sixth failed attempt the delivery is marked failed.
- Redirects are not followed.
- Only `http` and `https` URLs. Hosts that are or resolve to private, loopback or link-local
  addresses (`10.x`, `192.168.x`, `127.x`, `169.254.x`, `::1`, `fc00::/7`, …) are refused,
  unless the server sets `WEBHOOK_ALLOW_PRIVATE=true` (for receivers on your own network).
- Deliveries can arrive more than once and out of order: use `X-Webhook-Id` to ignore repeats
  and `occurredAt` to order them.

### Verifying the signature (Node.js)

Always verify against the **raw** request body, before parsing it.

```js
import { createHmac, timingSafeEqual } from "node:crypto";
import http from "node:http";

const SECRET = process.env.TASKS_WEBHOOK_SECRET;
const TOLERANCE_SECONDS = 300; // reject old (replayed) requests

function verify(headers, rawBody) {
  const timestamp = headers["x-webhook-timestamp"];
  const signature = headers["x-webhook-signature"];
  if (!timestamp || !signature) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) return false;
  const expected = "sha256=" + createHmac("sha256", SECRET).update(`${timestamp}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && timingSafeEqual(a, b);
}

const seen = new Set(); // use a database table in production

http
  .createServer((req, res) => {
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      if (req.method !== "POST" || !verify(req.headers, raw)) {
        res.writeHead(401).end();
        return;
      }
      const id = req.headers["x-webhook-id"];
      if (!seen.has(id)) {
        seen.add(id);
        const event = JSON.parse(raw);
        console.log(event.event, event.task.number, event.task.status);
      }
      res.writeHead(204).end(); // answer fast; do slow work in the background
    });
  })
  .listen(8080);
```

## Server configuration (for admins)

| Variable | Used for |
|---|---|
| `APP_URL` | links in notifications and the `url` field |
| `APP_NAME` | email header and the webhook `User-Agent` |
| `WEBHOOK_ALLOW_PRIVATE` | `true` to allow webhook URLs on private networks |

Webhooks, emails, WhatsApp and browser notifications are sent by the background worker
(`npm run worker`); without it they stay queued.

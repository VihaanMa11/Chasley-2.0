# Team Tasks

A self-hosted app for delegating and tracking a team's work: one-off and repeating tasks, checklists,
reminders on email / WhatsApp / browser push, per-person performance reports, and role-based permissions.
It runs on your own server with Docker: no per-user subscription.

## What it does

The full guide to every feature, rule and setting is in [`docs/OVERVIEW.md`](docs/OVERVIEW.md).

- **Tasks**: assign to one or many people (each gets their own copy), due date and time, priority,
  category, tags, people kept "in loop", checklist, sub tasks, files / photos / voice notes / links.
  Status flow Pending → In progress → Completed (re-open any time). *Overdue* is worked out automatically.
- **Repeating tasks**: daily, weekly (chosen weekdays), monthly (chosen dates), yearly, every N days, or
  custom (every N weeks on chosen days, or the 1st/2nd/3rd/4th/last weekday of the month), with an end
  date. Holidays and weekly offs are skipped.
- **Reminders**: any number per task, minutes / hours / days before or after the due time, per channel;
  a morning digest of pending work; an optional end-of-day report for managers.
- **Views**: My tasks, Delegated, In loop, All tasks, Deleted (restore); list, kanban (group by status,
  frequency, priority, category, person) and calendar (month / week / day); filters, saved filters,
  search (Ctrl K), CSV export.
- **Dashboard**: overdue / pending / in progress / completed / in time / delayed, with scores per person,
  category, tag, group, day and month.
- **Team & permissions**: admins, managers, team members and custom roles; a permission matrix with
  scopes (all / my team / assigned); reporting lines.
- **Also**: groups with shared task boards, task templates, activity feed, holidays, company links,
  idea board, notice board, webhooks and a REST API (see `docs/API.md`), CSV import for moving data in.

## Install on a server

Needs a Linux server with Docker (2 GB RAM is plenty for a team of 25–50) and, for HTTPS, a domain name
pointing at it.

```bash
git clone <this repository> team-tasks && cd team-tasks
cp .env.example .env
nano .env                       # set APP_URL, POSTGRES_PASSWORD, DOMAIN, SMTP_* …
docker compose --profile https up -d --build     # with automatic HTTPS (Caddy)
# or, behind your own reverse proxy on 127.0.0.1:3000:
docker compose up -d --build
```

Open the site: the first visit asks for the company name and creates the first admin account. Then add
your team under **My Team** (or upload them from a CSV), and set categories, holidays and notification
rules under **Settings**.

To look around with made-up people and tasks first, run this instead of the first-visit setup, on the
new, empty database (it refuses once anyone has signed up, and prints the demo logins):

```bash
docker compose run --rm worker node_modules/.bin/tsx scripts/seed-demo.ts
```

### Email, WhatsApp and push

- **Email**: fill the `SMTP_*` settings (any provider: Cloudflare Email Service, Amazon SES, Zoho, Google
  Workspace, your own). For Cloudflare, onboard your domain under Email Service → Email Sending, then use
  host `smtp.mx.cloudflare.net`, port `465`, `SMTP_SECURE=true`, user `api_token`, and a Cloudflare API
  token with **Email Sending: Edit** as the password. On Cloudflare's free Workers plan it only sends to
  verified destination addresses; Workers Paid sends to anyone. Check the settings with one email:

  ```bash
  docker compose run --rm worker node_modules/.bin/tsx scripts/email-test.ts you@example.com
  ```
- **WhatsApp**, either of two ways, then switch it on under Settings → Notifications. Messages go to the
  mobile number on each person's profile.
  - **XpertApi** (text, plus task files and photos): put the user ID and session name from your XpertApi
    send URL, and your API key, in `XPERTAPI_USER_ID`, `XPERTAPI_SESSION` and `XPERTAPI_API_KEY`. Check it
    by sending yourself one message (country code first, digits only; add `--file ./some.pdf` to send a
    file instead):

    ```bash
    docker compose run --rm worker node_modules/.bin/tsx scripts/whatsapp-test.ts 91XXXXXXXXXX
    ```

  - **Meta's WhatsApp Cloud API** (template messages): needs your own WhatsApp Business account and an
    approved message template. Put the access token in `WHATSAPP_TOKEN`, set `WHATSAPP_PROVIDER=meta`
    if XpertApi keys are also present, and set the phone number id and template under
    Settings → Notifications. Meta charges per message.
- **Browser push**: run `npx web-push generate-vapid-keys` once, put the keys in `.env`, rebuild. People
  turn it on from their profile. Works on Android and desktop browsers; on iPhone, after "Add to Home Screen".

### Backups

```bash
./scripts/backup.sh            # database + uploaded files → ./backups (keeps 14)
```

Run it nightly from cron and copy `./backups` off the server. To restore:

```bash
docker compose exec -T db pg_restore -U tasks -d tasks --clean --if-exists < backups/db-YYYYMMDD-HHMMSS.dump
docker compose run --rm --no-deps -T --entrypoint sh -v "$PWD/backups:/backup" app \
  -c "tar -xzf /backup/uploads-YYYYMMDD-HHMMSS.tar.gz -C /data"
```

### Updating

```bash
git pull && docker compose --profile https up -d --build   # migrations run automatically
```

## Moving data in from another system

Export tasks and team members from the old tool as CSV, then use **My Team → Upload members** and
**Settings → Import & export → Import tasks**. The importer matches common column names (title,
description, assigned-to email, due date, priority, category, frequency) and shows a preview with
row-by-row problems before anything is saved.

## Development

See `docs/DEVELOPING.md`.

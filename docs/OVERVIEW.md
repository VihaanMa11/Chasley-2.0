# Team Tasks: what it is and what it does

Team Tasks is a web app for handing out work to people and making sure it gets done on time. A
manager creates a task, gives it to one or more people with a deadline, and the app tracks it: it
reminds people, shows who is late, repeats routine work automatically, and scores each person on how
much of their work they finish on time.

It is **self-hosted**. The whole thing (app, database, background worker) runs on one server you
control, using Docker. There is no per-user fee and no outside service it depends on, apart from the
email, WhatsApp or push providers you choose to connect.

It works in any modern browser on desktop and phone. On phones it can be added to the home screen and
send browser notifications.

This document describes everything the app does, as built. For installing it see the
[README](../README.md), for the developer API see [API.md](API.md), and for working on the code see
[DEVELOPING.md](DEVELOPING.md).

---

## Contents

1. [At a glance](#1-at-a-glance)
2. [Key ideas](#2-key-ideas)
3. [Getting started](#3-getting-started)
4. [Tasks](#4-tasks)
5. [Repeating tasks](#5-repeating-tasks)
6. [Finding and viewing tasks](#6-finding-and-viewing-tasks)
7. [Templates, Activities and Holidays](#7-templates-activities-and-holidays)
8. [Dashboard and reports](#8-dashboard-and-reports)
9. [Reminders and notifications](#9-reminders-and-notifications)
10. [Roles and permissions](#10-roles-and-permissions)
11. [Managing the team](#11-managing-the-team)
12. [Your profile](#12-your-profile)
13. [Settings](#13-settings)
14. [Groups, Links, Idea Board and Notices](#14-groups-links-idea-board-and-notices)
15. [Importing and exporting](#15-importing-and-exporting)
16. [Connecting other systems: API and webhooks](#16-connecting-other-systems-api-and-webhooks)
17. [How it is built](#17-how-it-is-built)
18. [Running it on a server](#18-running-it-on-a-server)
19. [Security](#19-security)
20. [Testing](#20-testing)
21. [Not included, and known limits](#21-not-included-and-known-limits)

---

## 1. At a glance

| Area | What you get |
|---|---|
| Tasks | Title, description, one or many assignees (each gets their own copy), due date and time, priority, category, tags, people "in loop", checklist, attachments (files, photos, voice notes, links), reminders, sub tasks, updates and full history |
| Repeating work | Daily, weekly, monthly, yearly, every N days, or custom rules, created automatically on the day, skipping holidays |
| Status tracking | Pending → In progress → Completed, re-open any time; Overdue, In time and Delayed worked out automatically |
| Views | My Tasks, Delegated, In Loop, All Tasks, Deleted; list, kanban and calendar layouts; filters, saved filters, search |
| Dashboard | Counts, percentages and an on-time score per person, category, tag, group, day and month, with charts and CSV download |
| Reminders | Per-task reminders, a morning summary of pending work, an optional end-of-day report for managers |
| Channels | In-app inbox, email, WhatsApp (XpertApi text or Meta Cloud API), browser push, webhooks |
| People | Admin, Manager, Team Member and custom roles; a permission grid with scopes; reporting lines |
| Extras | Groups (shared boards), task templates, activity feed, holidays, company links, idea board, notice board |
| Data | CSV import of tasks and members, CSV export of tasks, task logs, reports, members and ideas; REST API |
| Running it | Docker Compose with PostgreSQL, automatic HTTPS (Caddy), one-command backups |

---

## 2. Key ideas

- **Workspace.** One company. Everything (people, tasks, settings) belongs to a workspace. The first
  person to open a new installation creates it.
- **Members.** People who can sign in. Each has a role, an optional manager they report to, and a
  **Task access** switch. Only people with task access can be given tasks, and only they get the
  morning summary and daily report.
- **Assigner and assignee.** The person who creates a task is its *assigner* ("Assigned by"); the
  person doing it is the *assignee* ("Assigned to"). One person can be both.
- **In loop.** Extra people who follow a task: they can see it, comment on it and get notified, but
  cannot change its status.
- **Task numbers.** Every task gets a number like **T-186**, unique in the workspace and never reused.
  You can search by it (`T-186`, `t186` or `186`).
- **Time zone.** All due times, reminders and daily messages use the workspace time zone (default
  Asia/Kolkata), set under Settings → General. There is no per-person time zone.
- **Statuses.** A task is stored as *Pending*, *In progress* or *Completed*. *Overdue* is not a
  stored status: a task is overdue when it is not completed and its due time has passed. A completed
  task is *In time* if it was completed on or before its due time, and *Delayed* if after.

---

## 3. Getting started

### First run

The first visit to a fresh installation opens **setup**. It asks for:

- company name (2–120 characters), industry (optional) and time zone
- your first name, last name, email and password

Setup creates the workspace, makes you its **Admin**, adds five starter categories (General,
Operations, Sales, Accounts, Admin), signs you in and opens the dashboard. Setup only works while
there are no users; after that the page redirects to sign-in, so nobody else can claim the workspace.

### Demo data

To try the app before entering real work, run `npm run seed:demo` on a new, empty database instead of
using setup (on a Docker install: `docker compose run --rm worker node_modules/.bin/tsx
scripts/seed-demo.ts`). It creates a workspace called "Demo Trading Co" with five made-up people (an
admin, a manager and three team members reporting to them), 13 tasks in every state (overdue, pending,
in progress, completed on time and late), repeating tasks, a sub task, comments, a holiday, links,
notices and ideas. Every demo account has the same password: the `DEMO_PASSWORD` setting if given,
otherwise a random one printed once at the end. Email notifications start switched off because the
addresses are made up. The command refuses to run once anyone has signed up, so it can never mix demo
data into real data.

### Signing in

- Sign in with email and password. Passwords are 8–200 characters.
- You stay signed in for 30 days. Every day you use the app, that is pushed out to a full 30 days again.
- After 10 wrong attempts for the same email from the same address, sign-in is blocked for 15 minutes.
- There is no "forgot password" email. The login page says to ask your admin, who can set a new
  password from My Team.
- Removed members cannot sign in ("Your account is not active").

### Recommended first steps for an admin

1. **Settings → General**: company details, time zone, weekly offs, what completing a task requires.
2. **Settings → Categories / Tags**: the lists people will pick from.
3. **Tasks → Holidays**: company holidays, so repeating tasks skip them.
4. **My Team → Add member** or **Upload members** (CSV): create accounts and reporting lines.
5. **Settings → Notifications**: which channels to use, the morning summary and daily report.
6. **Settings → Roles & permissions**: adjust what managers and members can do.
7. Optional: connect email (SMTP), WhatsApp and browser push on the server (see section 18).

---

## 4. Tasks

### Creating a task

Click the floating **Create task** button (shown to anyone with the *Create task* permission).

| Field | Details |
|---|---|
| Title | Required, up to 300 characters |
| Description | Optional, up to 10,000 characters |
| Assign to | Required, 1–200 people. Only active members with task access are offered |
| Due date and time | Required. Defaults to today at 18:00, or tomorrow if it is already past 17:00. For a repeating task this is the *start date* |
| Priority | High, Medium or Low (default High) |
| Category | One, optional |
| Tags | Up to 50 |
| In loop | Up to 200 people who follow the task |
| Group | Optional; shown when groups exist and you may create group tasks |
| Repeat | One-time (default) or a repeat rule (section 5), with an optional end date |
| Reminders | Up to 10, each with a channel, an amount (0–1000 minutes, hours or days) and before or after the due time. Pre-filled with the workspace defaults |
| Checklist | Up to 100 items of up to 500 characters |
| Attachments | Up to 20: files, photos (the photo button opens the camera on phones), voice notes recorded in the browser, and web links |

**Several assignees.** Each person gets their **own independent copy** with its own T-number, status
and history ("Each person gets their own copy of the task"). For a repeating task, each person gets
their own series.

**Assign another after this.** Keeps the form open after saving, clearing the title, description,
checklist and attachments, for entering many tasks quickly.

### The task drawer

Clicking a task opens its drawer (the link `?task=186` opens it directly). It shows the details,
status, timing (In time or Delayed once completed), checklist with a progress bar, sub tasks,
attachments, updates and history, plus the actions you are allowed to take.

### Changing status

- Buttons: **Start** (Pending → In progress), **Complete**, and **Re-open** (Completed → Pending).
  Any status can move to any other.
- The first start time and the completion time are recorded. Re-opening clears the completion time.
- **Who can change status:** the assignee, the assigner, or anyone whose *Edit* permission covers the
  task. People in loop and group members can view and comment, but not change status.
- **Completion requirements** (Settings → General, all off by default): a remark, an attachment (a
  file or voice note counts) and/or a photo. When any is on, *Complete* opens a dialog asking for
  them, and quick-complete buttons and bulk complete open the drawer instead.
- There is no approval step: completing a task is final until someone re-opens it.

### Editing

- People whose *Edit* permission covers the task can change its details. By default that is admins
  (all tasks), managers (their team's tasks and their own) and members (tasks they assigned or that are
  assigned to them).
- When the due time changes, reminders that have not gone off yet move with it.
- Fixed after creation: the repeat rule, start and end date, parent task, and the attachments added
  in the form. The checklist is managed from the drawer instead.
- Reassigning a task notifies the new assignee and the previous one.

### Checklist

The assignee, the assigner or an editor can tick, add and remove items in the drawer. The progress
bar shows done/total. Finishing the checklist is not required to complete the task.

### Sub tasks

With the *Create sub task* permission (admins by default), **Sub task** in the drawer creates a full
task linked to its parent, pre-filled with the parent's category and assignee. The parent lists its
sub tasks with their status, and lists show an "N sub" count. Completing a parent does not depend on
its sub tasks, and deleting a parent does not delete them.

### Attachments

- Files up to 25 MB each by default (set by the server's `UPLOAD_MAX_MB`).
- Images, PDFs and audio open in the browser; other files download.
- A task's files open only for people who can see that task. Anyone else gets "not found", even
  with the link.
- After a task is created, more files can be added through updates or the Complete dialog. Removing
  an attachment is not possible.

### Updates (comments)

Anyone who can see a task can post an update: text up to 10,000 characters, @mentions of up to 50
people, and up to 20 attachments. Mentioned people are notified. Updates cannot be edited or deleted.

### History

Every task keeps a timeline, newest first: created, edited (listing the fields changed), status
changes, updates, re-opened, deleted, restored and reassigned, with who did it and when.

### Deleting and restoring

- Deleting moves a task to **Deleted** (it is never erased). For a repeating task you can also choose
  **Delete and stop repeats**.
- Deleted tasks cannot be edited or have their status changed.
- **Restore** puts it back; it needs the same *Delete* permission scope.
- Deleted tasks are kept indefinitely. There is no permanent delete.

---

## 5. Repeating tasks

### Repeat rules

| Rule | Options |
|---|---|
| Daily | Every day |
| Weekly | One or more weekdays |
| Monthly | One or more dates (1–31). A date past the end of a month falls on its last day |
| Yearly | A month and day |
| Periodically | Every N days (1–365), counted from the start date |
| Custom | Every N weeks (1–52) on chosen weekdays, **or** the 1st / 2nd / 3rd / 4th / last chosen weekday of each month |

Every rule can have an **end date**. After it passes, the series stops.

### How copies are created

- When you save, the first matching date on or after the start date is created straight away.
- After that, the background worker creates each copy **on its own day**, shortly after midnight in
  the workspace time zone. Copies are not created weeks ahead.
- Each copy is a normal task with its own T-number, status, checklist and reminders.
- If the server was off, the worker catches up on missed days, up to 31 days back. A start date in the
  past therefore creates up to about 31 days of copies that are already overdue.
- The same day is never created twice.

### Holidays and weekly offs

- With **Skip holidays** on (the default), no copy is created on a company holiday, for any rule.
- Weekly offs (for example Sunday) are skipped for **Daily** and **Periodically** rules. Weekly,
  monthly, yearly and custom rules use the days you picked.
- A skipped day is simply skipped; the copy is not moved to another day.

### Changing a series

- Editing a copy offers **Also apply these changes to future repeats** (ticked by default). That
  copies the title, description, priority, category, assignee, group, people in loop, tags, reminders
  and due time to future copies. A changed due *date* only affects that one copy.
- **Stop repeating this task** ends the series (needs *Edit* permission). The drawer then shows
  "Repeats: Stopped". A stopped series cannot be restarted; create a new task instead.
- If the assignee is removed from the team, their series stop. Copies skip deleted categories, tags
  and groups and people who have left.

---

## 6. Finding and viewing tasks

### Views

| View | Shows |
|---|---|
| My Tasks | Tasks assigned to you |
| Delegated | Tasks you gave to other people (not ones you gave yourself) |
| In Loop | Tasks you follow |
| All Tasks | Everything you are allowed to see. Hidden for people whose *View others' tasks* is none (members, by default) |
| Deleted | Deleted tasks you can see, newest deletion first, with Restore |

**Who can see a task:** its assignee, assigner and people in loop; members of its group (or everyone,
for a public group); plus whatever your *View others' tasks* scope allows: everyone, your team (all
people reporting to you, directly or further down), or nobody else.

### Layouts

- **List**, sorted by due date (earliest or latest first). Hovering a row shows quick *Start* and
  *Complete* buttons for the assignee or assigner.
- **Kanban**, grouped by Status, Frequency, Priority, Category, Assigned by or Assigned to. When grouped
  by status, cards can be dragged between columns (except into Overdue, which is worked out).
- **Calendar**, by Month, Week or Day, with Previous / Next / Today. Month shows up to 3 tasks per day
  and Week up to 12, then "+N more". Clicking a day number opens that day.

### Narrowing down

- **Status tabs** with counts: All, Overdue, Pending, In progress, Completed. They never overlap: a
  late pending task counts only as Overdue.
- **Date range** (on the due date): Today, Yesterday, This / Last / Next week, This / Last / Next month,
  This year, or Any. Weeks start on Monday.
- **Filters**: Category, Assigned by, Assigned to, Frequency, Priority, Tag, and "Parent tasks only".
- **Saved filters**: save the current tab, range, filters, layout and sort under a name (up to 60
  characters), per view. They are private to you.
- **Search box**: matches title or T-number.
- **Quick search** (Ctrl K / Cmd K, or the search bar): finds tasks by title or number (at least 2
  characters, up to 12 results) and jumps to pages.

### Large lists

List and kanban show 500 tasks at a time, with **Show more** adding 500 more, up to 5,000. Beyond that
the app asks you to narrow the date range or filters. The calendar loads up to 1,500 tasks around the
month shown.

### Bulk actions (list layout)

Select tasks to **Complete** or **Delete** them together, up to 500 at a time. Deleting more than one
task needs the *Bulk delete tasks* permission (admins by default). In Deleted, you can bulk
**Restore**.

### Export

The download button exports the current view with its tab, filters and sort as CSV (up to 50,000
rows), if your *Export* permission allows it. See section 15 for the columns.

---

## 7. Templates, Activities and Holidays

### Task templates (Tasks → Templates)

- A template stores a title, description, priority, category, checklist and repeat rule. It has no
  people or dates.
- **Use** opens the Create task form pre-filled from the template.
- **Save as template** in a task's drawer makes a template from that task (people, dates, attachments,
  tags and reminders are not copied).
- The page has search and filters for creator and category. Deleting a template does not affect tasks
  already made from it.
- Everyone can view, create, edit and delete templates by default (adjustable per role).

### Activities (Tasks → Activities)

A feed of every update on tasks you can see, grouped by day, 50 per page. Search by task title, number
or update text; filter by date range and by who made the update. A side list shows how many updates
each person made; click a name to filter. Deleted tasks appear struck through.

### Holidays (Tasks → Holidays)

- Everyone can see the list; adding or removing needs *Workspace settings* permission.
- Each holiday has a name and a date, one per date. The list is grouped by year and flags holidays that
  fall on a weekly off.
- **Effect:** repeating tasks skip the day, and the morning summary is not sent. One-time tasks and
  their due dates are not changed.

---

## 8. Dashboard and reports

The dashboard counts only tasks you are allowed to see, and never deleted ones.

### Score

**Score = in-time tasks ÷ all tasks × 100**, rounded. It is green from 70 to 100, amber from 40 to 69
and red below 40, and blank when there are no tasks. *This formula is an assumption the business
should confirm before go-live; it lives in one function (`src/server/reports.ts`) and is easy to
change.*

### What it shows

- **Header**: the score ring, total task count and the period.
- **Cards**: Overdue, Pending, In progress, Completed, In time and Delayed, each with its % of the total.
  Clicking a card opens the matching task list.
- **Filters**: search, due-date range (Today, Yesterday, This week (the default), Last week, This month,
  Last month, This year, All time, or custom dates), Assigned to, Category, Tag, Frequency.
- **Report tabs**, each a sortable table with Total, Score, Overdue, Pending, In progress, In time and
  Delayed:

| Tab | One row per |
|---|---|
| Employees | Person |
| Categories | Category (plus a "No category" row) |
| My report | Category, for your own tasks |
| Delegated | Person you gave tasks to |
| Daily | Due day |
| Monthly | Due month |
| Overdue | Person with late work: overdue count, score, overdue since, days overdue, total |
| Tags | Tag |
| Groups | Group |

- **Charts**: donuts for open tasks (overdue / pending / in progress), completion % and timeliness %,
  plus stacked bars by employee and by category.
- **Click-through**: every number in a table opens the exact list of tasks behind it, with the same
  filters.
- **Download**: each tab can be downloaded as CSV (with % columns), named like
  `task-report-employees-this-week-2026-12-18.csv`.

---

## 9. Reminders and notifications

### What triggers a notification

| Event | When | Who hears about it |
|---|---|---|
| New task | A task is created (in the app, by the API, or by a repeat) | Assignee, assigner, people in loop |
| Task edited | Details change or the task is reassigned | The same, plus the previous assignee on reassignment |
| In progress / Completed / Re-opened | Status changes | Assignee, assigner, people in loop |
| Update | Someone posts an update | The same, plus anyone @mentioned |
| Reminder | A task's reminder time arrives | The assignee only |
| Pending tasks (morning summary) | Once a day | Each person with open work due today or late |
| Daily report | Once a day, if switched on | Admins and managers |
| Tasks moved to you | An admin reassigns someone's work to you | The new assignee |

The person who made a change is never notified about their own change, and only active members are
notified. Tasks brought in by CSV import do not notify anyone.

### Channels

- **In-app**: always on. The bell in the top bar shows the unread count (refreshed every 30 seconds),
  the latest 30 items, "Mark all read" and "See all". The **Notifications** page lists everything with
  All / Unread filters, 50 per page. Clicking an item opens the task and marks it read.
- **Email** (on by default once the server has SMTP details): a formatted message with an "Open task"
  button.
- **Browser push** (on by default once the server has push keys): each person turns it on per device
  from their profile. Works on desktop and Android browsers, and on iPhone after "Add to Home Screen".
- **WhatsApp** (off by default): messages go to the mobile number on each member's profile (their
  country code plus number). The server sends them one of two ways, chosen in its settings (section 18):
  - **XpertApi**: a plain-text message from the WhatsApp number linked to an XpertApi session, with the
    title in bold, the text, and a link to the task. Uploaded files follow as their own messages a few
    seconds later, captioned with the task: photos as pictures, PDFs as PDFs, anything else as a
    document. A new task's files go with its "New task" message; files added with a comment or a
    status change (such as completion proof) go with that message. Links are not sent as files, at
    most 10 files go with one message, and the automatic copies of a repeating task don't resend its
    files. A file deleted before it goes out is not sent.
  - **Meta's WhatsApp Cloud API**: an approved message template with two variables (title and text)
    from your own WhatsApp Business account. Meta charges per message.

  If sending fails because the session is offline, the key is wrong or the service is down, the app
  tries again later (see "Delivery and retries" below). Settings → Notifications shows which way is in use and
  whether it is set up.
- **Webhooks**: send task events to another system (section 16).

Under **Settings → Notifications** the admin chooses which channels each event uses (email and push for
every event by default). Each event can also be limited by role and task frequency, for example so
managers are not emailed every time a daily task is created. These limits apply to email, push and
WhatsApp; the in-app inbox always gets everything.

### Per-task reminders

Each task can have up to 10 reminders, such as "30 minutes before, by push" or "1 day after, by email".
They go to the assignee only, along with an in-app notification ("Due in 30 minutes" or "Overdue since
…"). A reminder is dropped if the task is completed or deleted by then, if the person has left, or if
it is more than 24 hours late (for example after a long outage).

### Morning summary

Sent once a day at the set time (default 10:30, on by default) to every active member with task access
who has open tasks that are overdue or due today, for example "3 overdue, 2 due today", linking to My
Tasks. It is not sent on weekly offs or holidays.

### Daily report

Off by default (default time 19:00). When on, each admin and manager gets a table, one row per person:
completed today, overdue and still due today, with totals, sorted by most overdue. Each recipient only
sees the people their permissions allow. It arrives in-app and by email, with an "Open dashboard" link.

### Delivery and retries

Outgoing messages queue up and are sent by the background worker. If a send fails it is retried after
1 minute, 5 minutes, 30 minutes, 2 hours and 12 hours, then marked failed. Messages for a channel that
is not set up (for example no phone number) are skipped. Sent records are cleared after 30 days and read
notifications after 180 days.

---

## 10. Roles and permissions

### Roles

- **Admin**: everything. The Admin role cannot be edited, always keeps workspace settings, and only
  admins can make or manage other admins. The last admin cannot be demoted or removed.
- **Manager** and **Team Member**: adjustable from **Settings → Roles & permissions**.
- **Custom roles** (up to 30): each is based on Manager or Team Member and stores only what differs, for
  example "Team lead". Deleting a custom role returns its members to the base role.
- Nobody can give someone a role with workspace settings unless they have it themselves.

### Scopes

Some permissions are on/off; others have a **scope**:

| Scope | Means |
|---|---|
| All | Every record in the workspace |
| My team + assigned | Tasks you assigned or that are assigned to you, plus tasks of everyone reporting to you, directly or further down |
| My team | For task viewing/exporting: your team's tasks. On My Team: you and the people below you |
| Assigned | Only tasks you assigned or that are assigned to you |
| None | Nothing |

**Your team** is everyone below you in the reporting chain (people who report to you, the people who
report to them, and so on). Whatever the scope, everyone always sees tasks they assigned, own or follow,
and tasks in groups they can see.

### The permission grid and its defaults

| Permission | Type | Admin | Manager | Team Member |
|---|---|---|---|---|
| Templates: create / edit / view / delete | on/off | on | on | on |
| Task: create | on/off | on | on | on |
| Task: edit | scope | All | My team + assigned | Assigned |
| Task: delete | scope | All | Assigned | Assigned |
| Task: view others' tasks | scope | All | My team | None |
| Task: import | on/off | on | on | off |
| Task: export | scope | All | My team | None |
| My team: add | on/off | on | off | off |
| My team: edit (also reassign tasks, reset passwords) | scope | All | None | None |
| My team: delete (remove members, delete their tasks) | scope | All | None | None |
| My team: view | scope | All | All | All |
| Links: add / edit / delete | on/off | on | on | on |
| Create category / tag | on/off | on | on | on |
| Create group | on/off | on | on | on |
| Create group task | on/off | on | on | on |
| Create sub task | on/off | on | off | off |
| Bulk delete tasks | on/off | on | off | off |
| Webhooks / API keys / WhatsApp | on/off | on | off | off |
| Workspace settings | on/off | on (always) | off | off |
| Post notices | on/off | on | on | off |

Permission changes take effect the next time each person opens a page.

---

## 11. Managing the team

**My Team** lists members with counters (active members, with task access), search (name, email,
phone) and filters (role, reporting manager, task access).

### Adding people

There are no email invitations: an admin creates the account and shares the email and password.

- Fields: first name and email (required), last name, mobile (country code, default +91, and 6–15
  digits), role, reporting manager, task access (default on), and a password (at least 8 characters,
  with a button that generates a 12-character one).
- Adding someone with the email of a removed member brings that person back.

### Editing

Same fields except the password. Reporting loops are blocked, and managers cannot change their own role.

### Row actions

| Action | Needs | What it does |
|---|---|---|
| Edit | My team: edit | Change details, role, manager, task access |
| Reset password | My team: edit | Sets a new password and signs the person out everywhere. Not for your own account; only admins can reset an admin |
| Reassign all tasks | My team: edit | Moves every open task (and their repeats) to another member with task access. Each task's history records it and the new person is notified |
| Delete all tasks | My team: delete | Moves their open tasks to Deleted (restorable), optionally stopping repeats. Completed tasks stay |
| Remove member | My team: delete | Removes access and signs them out. Their tasks and history stay; their repeats stop; their direct reports move up to their manager. You cannot remove yourself or the only admin |

### Upload members from CSV

Columns: First name, Last name, Email, Country code, Phone, Role, Reports to (email), Task access,
Password. Common alternative headings are recognised, and a single "Name" column is split. Up to 500
rows; only first name and email are required. A blank role means Team Member; a blank password uses a
default you type in. "Reports to" can point at another row in the same file. A preview marks each row
as new, coming back, or with errors, and only clean rows are added.

### Export members

CSV of the filtered list (no passwords), plus a blank template.

---

## 12. Your profile

Open it from the account menu (**Profile & password**).

- Change your name, mobile number and photo (PNG, JPG, GIF or WebP up to 5 MB). Your email is changed
  by an admin.
- Change your password (current password required). Your other devices are signed out.
- Turn **browser notifications** on or off for this device.
- See where you are signed in (date, browser, address) and sign out all other devices.

---

## 13. Settings

**Who sees Settings:** anyone with workspace settings, category/tag, integrations, import or export
rights. Team members see it by default, but only the Categories and Tags pages.

| Page | Needs | Contents |
|---|---|---|
| General | Workspace settings | Company name, industry, team size, time zone, weekly offs (default Sunday; at least one working day), completion requirements (remark / attachment / photo) |
| Categories | Create category / tag | Name (60 characters), colour, optional parent, order, usage counts. Deleting hides it from new tasks; existing tasks keep it |
| Tags | Create category / tag | Name (40 characters, unique), colour |
| Holidays | Workspace settings to edit | See section 7 |
| Notifications | Workspace settings | Email / push / WhatsApp switches, morning summary on/off and time, daily report on/off and time, default reminders for new tasks, channels per event, limits by role and frequency, WhatsApp Business details (phone number ID, template name, language; only when Meta sends) |
| Roles & permissions | Workspace settings | The permission grid and custom roles (section 10) |
| Integrations | Webhooks / API keys | Webhooks and API keys (section 16) |
| Import & export | Import, or an Export scope | Section 15 |

The product name shown in the app ("Team Tasks") is set on the server with `APP_NAME`.

---

## 14. Groups, Links, Idea Board and Notices

### Groups

Shared task boards for a project, site or department.

- A group has a picture, name, description, members and a **Public** switch. Admins, members, the
  creator, or (if public) everyone can see it and its tasks.
- The group page shows members, status tabs with counts, search, and the group's tasks, with
  **New task** for people allowed to create group tasks.
- Only the creator or an admin can edit or delete a group. Deleting hides it but keeps its tasks.

### Links

A shared list of company web links (forms, drives, dashboards). Each has a title, address, category and
description. Everyone can see the list, with search and category filters; adding, editing and deleting
each have their own permission.

### Idea Board

Personal notes and ideas, with **My ideas** and **Shared with me** tabs. Each idea has a title, details,
category and the people it is shared with, who can read it. Only the author can change it. Search, sort,
category filter and CSV export are available. There is no voting or commenting.

### Notices

Company announcements. People with *Post notices* write a title, message and optionally **pin** it.
Pinned notices come first. Each person's read state is tracked: opening a notice marks it read, there is
"Mark all read", and the sidebar shows an unread count. Posting a notice does not send a notification.

---

## 15. Importing and exporting

### Importing tasks (Settings → Import & export)

Bring tasks over from another system with a CSV file (a template can be downloaded).

| Column (any of these headings) | Notes |
|---|---|
| Title / Task Title / Task Name / Task | Required, up to 300 characters |
| Description / Task Description / Details / Notes | |
| Assigned to email / Assignee Email / Email / Doer Email | One of the two assignee columns is required |
| Assigned To / Assignee / Assigned To Name / Doer | An email or a unique full name |
| Due / Due Date / Target Date / Deadline / Due On / Due Date Time | Required. YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, "18 Dec 2026" or "Dec 18, 2026", optionally with a time |
| Due Time / Time / Target Time | Default 18:00 |
| Priority | High / Medium / Low (also H/M/L, P1–P3, 1–3). Default High |
| Category / Category Name | Matched by name; created if missing (when the importer may manage categories) |
| Tags / Tag | Separated by `;` or `,`; created if missing |
| Frequency / Repeat / Repeats / Task Frequency | Daily / weekly / monthly / yearly rows become repeating only if you tick that option |

- Up to 2,000 rows per file.
- A preview shows which columns were recognised, every row's errors and warnings, and counts of ready,
  problem and duplicate rows **before anything is saved**.
- "Skip rows already in the workspace" (on by default) skips rows with the same title, assignee and due
  time.
- Imported tasks start as Pending, with the importer as assigner and the default reminders, and are
  imported **quietly** (no notifications).

### Exports (all CSV, UTF-8, open in Excel)

| Export | Where | Contents |
|---|---|---|
| Tasks | Task views, or Settings → Import & export | Task no, Title, Description, Status, Overdue, Priority, Category, Tags, Assigned to, Assigned to email, Assigned by, Due, Completed at, In time / Delayed, Frequency, Created. Up to 50,000 rows |
| Task logs | Settings → Import & export | Every history entry in a date range: task, action, status from/to, comment, by, at |
| Reports | Dashboard | The current report tab |
| Members | My Team | The filtered member list |
| Ideas | Idea Board | Your ideas |

Exports respect permissions: you only get rows you are allowed to see. Cells that a spreadsheet would
treat as a formula are neutralised.

---

## 16. Connecting other systems: API and webhooks

Both are managed under **Settings → Integrations** (admins by default). Full details and examples are in
[API.md](API.md).

### REST API

- Create an **API key** (it starts with `tt_` and is shown once). Send it as
  `Authorization: Bearer <key>`.
- A key acts as the person who created it, with their permissions. If that person is removed, the key
  stops working.
- Up to 120 requests per minute per key.

| Method and path | Does |
|---|---|
| `GET /api/v1/tasks` | List tasks (filter by status, assignee email, due-date range; paged) |
| `POST /api/v1/tasks` | Create a task (one copy per assignee), with the same options as the app |
| `GET /api/v1/tasks/{number}` | One task with its checklist, reminders, attachments, activity and sub tasks |
| `POST /api/v1/tasks/{number}/status` | Change status, with an optional comment |
| `POST /api/v1/tasks/{number}/comments` | Add an update |

Changes made through the API notify people and fire webhooks just like changes in the app.

### Webhooks

A webhook sends a signed HTTPS request to another system whenever a chosen task event happens (created,
edited, update, in progress, completed, re-opened). Each request carries the event, the time, who did it
and the task, and is signed with HMAC-SHA256 so the receiver can check it came from your installation.
Failed deliveries retry on the same schedule as other messages, and each webhook shows its last delivery
result. For safety, webhooks cannot point at private or internal network addresses.

---

## 17. How it is built

| Part | Technology |
|---|---|
| Web app | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS, shadcn/ui components |
| Database | PostgreSQL 17, accessed through Drizzle ORM (30 tables, one migration) |
| Background worker | A separate Node process that runs every 30 seconds |
| Email / push / WhatsApp | nodemailer (SMTP), web-push (VAPID), XpertApi or Meta WhatsApp Cloud API |
| Charts, dates, CSV | Recharts, Luxon, PapaParse |
| HTTPS | Caddy (automatic certificates) |

**Where things live in the code:**

| Path | What |
|---|---|
| `src/db/schema.ts` | The data model |
| `src/lib/` | Shared rules: permissions, settings defaults, repeat rules, time zones, validation |
| `src/server/` | Business logic, shared by the web app, the worker and the API |
| `src/app/(app)/` | The screens behind sign-in; `src/app/(auth)/` sign-in and setup |
| `src/app/api/v1/` | The public REST API |
| `src/server/jobs/`, `src/server/channels/` | Worker jobs and delivery channels |
| `worker/index.ts` | The worker's main loop |

**The worker.** Every 30 seconds it creates the day's repeating tasks, sends due reminders, sends the
morning summary and daily report at their times, and delivers queued email / push / WhatsApp / webhook
messages. Once a day it clears old records. Only one worker runs at a time (a database lock); a second
copy waits on standby and takes over if the first stops. If the database is briefly down, it keeps
retrying.

---

## 18. Running it on a server

Full instructions are in the [README](../README.md). In short:

```bash
cp .env.example .env        # set APP_URL, POSTGRES_PASSWORD, DOMAIN, SMTP_* …
docker compose --profile https up -d --build
```

### What runs

| Service | Role |
|---|---|
| `db` | PostgreSQL 17, data kept in a Docker volume |
| `migrate` | Applies database changes, then exits, before the app and worker start |
| `app` | The website, on `127.0.0.1:3000` |
| `worker` | Background jobs |
| `caddy` | Public HTTPS on ports 80/443 with automatic certificates (the `https` profile; leave it off if you have your own proxy) |

A 2 GB RAM server is plenty for a team of 25–50.

### Settings (`.env`)

| Setting | Purpose |
|---|---|
| `APP_URL` | The public address, used in links and emails |
| `APP_NAME` | Product name shown in the app (default "Team Tasks") |
| `POSTGRES_PASSWORD` | Database password |
| `DOMAIN` | Domain for automatic HTTPS |
| `APP_PORT` | Local port when using your own proxy (default 3000) |
| `UPLOAD_DIR`, `UPLOAD_MAX_MB` | Where files are stored, and the size limit (default 25 MB) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Email sending through any SMTP service, for example Cloudflare Email Service (`smtp.mx.cloudflare.net`, port 465, user `api_token`, an API token as the password) |
| `WHATSAPP_PROVIDER` | `xpertapi` or `meta`; empty picks XpertApi when its key is set |
| `XPERTAPI_USER_ID`, `XPERTAPI_SESSION`, `XPERTAPI_API_KEY` | XpertApi account, WhatsApp session and key (`XPERTAPI_BASE_URL` defaults to https://api.xpertapi.in) |
| `WHATSAPP_TOKEN` | Meta WhatsApp Cloud API access token |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Browser push keys (`npx web-push generate-vapid-keys`) |
| `WEBHOOK_ALLOW_PRIVATE` | Allow webhooks to internal addresses (default false) |
| `WORKER_TICK_MS` | How often the worker runs (default 30000) |

### Backups and updates

- `./scripts/backup.sh` saves the database and uploaded files to `./backups`, keeping the last 14. Run it
  nightly and copy the folder off the server. The README has the restore commands.
- Updating: `git pull && docker compose --profile https up -d --build`. Database changes apply
  automatically.

---

## 19. Security

- **Passwords** are stored as scrypt hashes, never in plain text.
- **Sessions** use a random token in an HttpOnly, SameSite cookie (Secure over HTTPS); only a hash of the
  token is stored. Removing a member or resetting their password signs them out everywhere.
- **Sign-in throttling** blocks repeated wrong passwords.
- **Permissions are checked on the server** for every action, every list and every file download, and
  all data is kept separate per workspace. The API answers "not found" for tasks the key's owner cannot see.
- **API keys** are stored only as hashes, are rate-limited, and stop working when their owner leaves.
- **Webhooks and push** refuse private and internal network addresses, including after DNS lookups
  (protection against server-side request forgery). Webhook requests are signed.
- **Exports** neutralise spreadsheet formulas; **emails** escape all text.
- **HTTPS headers** (HSTS, no framing, no content sniffing, strict referrer policy) are added by Caddy.
  Downloads carry their own strict content policy.
- **Logs** never include message bodies or secrets.

---

## 20. Testing

- **202 automated tests** (Vitest) cover repeat rules, time zones, reminders, the morning summary and
  daily report, delivery retries, webhook signing and address blocking, WhatsApp text and file sending (XpertApi and
  Meta) and email formatting,
  the dashboard maths and links, CSV import and export, team and role rules, who can open files, and
  the API.
- **Browser smoke test** (`tests/e2e/smoke.mjs`): setup, sign-in, one-off and repeating tasks, the drawer,
  kanban, calendar and search, in a real browser.
- **Screen audit** (`tests/e2e/rea-audit.mjs`): opens 26 screens and checks for console errors, failed
  requests and unlabelled controls, with screenshots. Last run: no problems found.

---

## 21. Not included, and known limits

These are deliberate gaps or limits in the current version, so nobody is surprised:

**Accounts**
- No "forgot password" email; an admin resets passwords.
- No email invitations; the admin creates accounts and shares the password.
- No two-factor sign-in.
- No way to temporarily disable a member; they are removed (and can be added back with the same email).
- No personal time zone or personal notification preferences; both are workspace-wide.

**Tasks**
- No approval step before a task counts as completed.
- No permanent delete; deleted tasks stay restorable.
- Attachments cannot be removed, and updates cannot be edited or deleted.
- The repeat rule cannot be changed after creation, and a stopped series cannot be restarted.
- Holidays do not move one-time tasks' due dates.

**Other**
- Ideas have no voting or comments; posting a notice sends no notification.
- No logo upload; the product name comes from the server setting.
- Exports are CSV only (no PDF or Excel files).
- Profile photos and group pictures can be opened by any member of the workspace. A browser that has
  already opened a task's file may keep showing it for up to an hour after the person loses access.
- The sign-in throttle and API rate limit are kept in memory, so they reset when the app restarts.
- The on-time score formula (section 8) should be confirmed by the business before go-live.

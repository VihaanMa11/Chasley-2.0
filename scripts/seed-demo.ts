/**
 * Fills an empty database with a demo workspace: five people, tasks in every state, repeating
 * tasks, a sub task, comments, a holiday, links, notices and ideas. For trying the app out; it
 * refuses to run once anyone has signed up, so it can never mix demo data into real data.
 *
 *   npm run seed:demo
 *
 * Every demo account gets the same password: DEMO_PASSWORD if set (8+ characters), otherwise a
 * random one that is printed once at the end. DEMO_TIMEZONE sets the workspace time zone
 * (default Asia/Kolkata). Email notifications start switched off, because the people are made up.
 */
import { randomBytes } from "node:crypto";
import { and, count, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  categories,
  holidays,
  ideas,
  links,
  memberships,
  notices,
  tags,
  tasks,
  taskUpdates,
  users,
  workspaces,
} from "@/db/schema";
import { hashPassword, passwordProblem } from "@/lib/auth/password";
import { STARTER_CATEGORIES } from "@/lib/starter";
import { DEFAULT_TZ, zonedToUtc } from "@/lib/time";
import type { Priority, RepeatRule } from "@/lib/types";
import type { Actor } from "@/server/actor";
import { actorForUser } from "@/server/actor-db";
import { addDays, localClock } from "@/server/jobs/rules";
import { addComment, changeStatus, createTasks } from "@/server/tasks";

const PEOPLE = [
  { key: "asha", firstName: "Asha", lastName: "Rao", role: "admin", title: "Admin" },
  { key: "rohan", firstName: "Rohan", lastName: "Mehta", role: "manager", title: "Manager", reportsTo: "asha" },
  { key: "priya", firstName: "Priya", lastName: "Shah", role: "member", title: "Team member", reportsTo: "rohan" },
  { key: "kabir", firstName: "Kabir", lastName: "Singh", role: "member", title: "Team member", reportsTo: "rohan" },
  { key: "neha", firstName: "Neha", lastName: "Verma", role: "member", title: "Team member", reportsTo: "asha" },
] as const;
type Who = (typeof PEOPLE)[number]["key"];

const email = (who: Who) => `${who}@demo.test`;

async function main() {
  const [{ n }] = await db.select({ n: count() }).from(users);
  if (n > 0) {
    console.error("This database already has users, so the demo was not added. Run it on a new, empty database.");
    process.exitCode = 1;
    return;
  }

  const timezone = process.env.DEMO_TIMEZONE?.trim() || DEFAULT_TZ;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timezone });
  } catch {
    throw new Error(`DEMO_TIMEZONE "${timezone}" is not a time zone.`);
  }
  const password = process.env.DEMO_PASSWORD || randomBytes(12).toString("base64url");
  const pwErr = passwordProblem(password);
  if (pwErr) throw new Error(`DEMO_PASSWORD: ${pwErr}`);
  const passwordHash = await hashPassword(password);

  // ---------------------------------------------------------------- workspace, people, lists
  const ids = {} as Record<Who, string>;
  const ref = await db.transaction(async (tx) => {
    const [ws] = await tx
      .insert(workspaces)
      .values({ name: "Demo Trading Co", industry: "Wholesale", timezone, settings: { notifyEmail: false } })
      .returning();
    for (const p of PEOPLE) {
      const [u] = await tx
        .insert(users)
        .values({ email: email(p.key), passwordHash, firstName: p.firstName, lastName: p.lastName })
        .returning();
      ids[p.key] = u.id;
    }
    await tx.insert(memberships).values(
      PEOPLE.map((p) => ({
        workspaceId: ws.id,
        userId: ids[p.key],
        role: p.role,
        reportsTo: "reportsTo" in p ? ids[p.reportsTo] : null,
      })),
    );
    const cats = await tx
      .insert(categories)
      .values(STARTER_CATEGORIES.map(([name, color], i) => ({ workspaceId: ws.id, name, color, sortOrder: i })))
      .returning();
    const tagRows = await tx
      .insert(tags)
      .values([
        { workspaceId: ws.id, name: "Client", color: "#dc2626" },
        { workspaceId: ws.id, name: "Internal", color: "#0ea5e9" },
        { workspaceId: ws.id, name: "Follow-up", color: "#f59e0b" },
      ])
      .returning();
    return {
      ws,
      cat: Object.fromEntries(cats.map((c) => [c.name, c.id])) as Record<string, string>,
      tag: Object.fromEntries(tagRows.map((t) => [t.name, t.id])) as Record<string, string>,
    };
  });
  const wsId = ref.ws.id;
  const today = localClock(new Date(), timezone).date;
  const day = (n: number) => addDays(today, n);

  await db.insert(holidays).values({ workspaceId: wsId, name: "Company offsite", date: day(21) });

  const actors = {} as Record<Who, Actor>;
  for (const p of PEOPLE) {
    const a = await actorForUser(wsId, ids[p.key]);
    if (!a) throw new Error(`Could not load ${p.firstName}.`);
    actors[p.key] = a;
  }

  // ---------------------------------------------------------------- tasks
  type Spec = {
    by: Who;
    to: Who[];
    title: string;
    due: number; // days from today
    time?: string;
    priority: Priority;
    category: string;
    tags?: string[];
    loop?: Who[];
    checklist?: string[];
    description?: string;
    repeat?: RepeatRule;
    parent?: string;
  };
  async function task(s: Spec) {
    const created = await createTasks(
      actors[s.by],
      {
        title: s.title,
        description: s.description ?? null,
        assigneeIds: s.to.map((w) => ids[w]),
        dueDate: day(s.due),
        dueTime: s.time ?? "18:00",
        priority: s.priority,
        categoryId: ref.cat[s.category],
        tagIds: (s.tags ?? []).map((t) => ref.tag[t]),
        watcherIds: (s.loop ?? []).map((w) => ids[w]),
        checklist: s.checklist ?? [],
        repeat: s.repeat ?? null,
        parentTaskId: s.parent ?? null,
      },
      { silent: true },
    );
    return created[0];
  }

  const hiring = await task({
    by: "asha",
    to: ["rohan"],
    title: "Review the hiring plan for next quarter",
    due: 3,
    priority: "high",
    category: "Operations",
    tags: ["Internal"],
    checklist: ["Headcount by team", "Budget check", "Interview panel"],
    description: "Share a short summary with the owners before the monthly review.",
  });
  await task({
    by: "asha",
    to: ["priya"],
    title: "Shortlist candidates for the operations role",
    due: 2,
    priority: "medium",
    category: "Operations",
    parent: hiring.id,
  });
  await task({ by: "asha", to: ["neha"], title: "Renew the office internet contract", due: -2, priority: "medium", category: "Admin" });
  const followUp = await task({
    by: "rohan",
    to: ["priya"],
    title: "Call back Sharma Traders about their pending order",
    due: 0,
    time: "17:00",
    priority: "high",
    category: "Sales",
    tags: ["Client", "Follow-up"],
    loop: ["asha"],
  });
  const invoices = await task({
    by: "rohan",
    to: ["kabir"],
    title: "Prepare this month's GST invoice batch",
    due: -1,
    priority: "high",
    category: "Accounts",
    checklist: ["Export sales register", "Match with delivery notes", "Send to the accountant"],
  });
  await task({ by: "rohan", to: ["kabir"], title: "Update the price list on the website", due: 5, priority: "low", category: "Sales" });
  const payment = await task({
    by: "rohan",
    to: ["priya"],
    title: "Collect the overdue payment from Mehta & Co",
    due: -4,
    priority: "high",
    category: "Accounts",
    tags: ["Client"],
  });
  const venue = await task({ by: "asha", to: ["kabir"], title: "Book a venue for the team offsite", due: 10, priority: "medium", category: "Admin" });
  const stock = await task({ by: "asha", to: ["neha"], title: "Count stock in the back store", due: -3, priority: "low", category: "Operations" });
  await task({
    by: "asha",
    to: ["priya", "kabir"],
    title: "Send weekly sales numbers",
    due: 0,
    time: "16:00",
    priority: "medium",
    category: "Sales",
    repeat: { kind: "weekly", weekdays: [5] },
  });
  await task({
    by: "rohan",
    to: ["neha"],
    title: "Check the shared inbox and reply to new enquiries",
    due: 0,
    time: "11:00",
    priority: "medium",
    category: "General",
    repeat: { kind: "daily", skipOffDays: true },
  });
  await task({
    by: "asha",
    to: ["rohan"],
    title: "Pay the warehouse rent",
    due: 0,
    priority: "high",
    category: "Accounts",
    repeat: { kind: "monthly", monthDates: [5] },
  });

  // ---------------------------------------------------------------- progress, comments
  await changeStatus(actors.kabir, invoices.id, "in_progress", { comment: "Sales register exported, matching now." });
  await changeStatus(actors.rohan, hiring.id, "in_progress");
  await addComment(actors.priya, followUp.id, { comment: "Left a message, they will call back after lunch." });
  await addComment(actors.asha, followUp.id, { comment: "Thanks. Please confirm the delivery date with them too." });
  await changeStatus(actors.priya, payment.id, "completed", { comment: "Received by bank transfer." });
  await changeStatus(actors.kabir, venue.id, "completed", { comment: "Booked the hall, confirmation is in the shared drive." });
  await changeStatus(actors.neha, stock.id, "completed");
  // finished at believable times (the payment late, the venue early, the stock count on its day),
  // with the history entry moved to match
  async function finishedAt(taskId: string, d: number, hm: string) {
    const when = zonedToUtc(day(d), hm, timezone);
    await db.update(tasks).set({ completedAt: when, updatedAt: when }).where(eq(tasks.id, taskId));
    await db
      .update(taskUpdates)
      .set({ createdAt: when })
      .where(and(eq(taskUpdates.taskId, taskId), eq(taskUpdates.statusTo, "completed")));
  }
  await finishedAt(payment.id, -1, "11:30");
  await finishedAt(venue.id, -1, "16:00");
  await finishedAt(stock.id, -3, "15:00");

  // ---------------------------------------------------------------- links, notices, ideas
  await db.insert(links).values([
    { workspaceId: wsId, category: "Accounts", title: "GST portal", url: "https://www.gst.gov.in/", createdBy: ids.asha },
    { workspaceId: wsId, category: "General", title: "Company holiday list", url: "https://example.com/holidays", createdBy: ids.asha, description: "Replace with your own link." },
  ]);
  await db.insert(notices).values([
    { workspaceId: wsId, title: "Welcome to the demo", body: "This workspace has made-up people and tasks so you can try every screen. Sign in as different people to see what each role can do.", pinned: true, createdBy: ids.asha },
    { workspaceId: wsId, title: "Offsite in three weeks", body: `The team offsite is on ${day(21)}. Repeating tasks skip that day.`, createdBy: ids.rohan },
  ]);
  await db.insert(ideas).values([
    { workspaceId: wsId, title: "Send customers a WhatsApp message when their order ships", category: "Sales", createdBy: ids.priya },
    { workspaceId: wsId, title: "Keep a printed stock sheet next to the back store door", category: "Operations", createdBy: ids.neha },
  ]);

  const [{ total }] = await db.select({ total: count() }).from(tasks).where(eq(tasks.workspaceId, wsId));
  console.log(`Demo workspace "${ref.ws.name}" is ready, with ${total} tasks (time zone ${timezone}).\n`);
  console.log("Sign in as any of these people:");
  for (const p of PEOPLE) console.log(`  ${email(p.key).padEnd(18)} ${p.firstName} ${p.lastName} (${p.title})`);
  console.log(
    process.env.DEMO_PASSWORD
      ? "\nThe password for every account is the DEMO_PASSWORD you set."
      : `\nThe password for every account is: ${password}\nIt is shown only this once. Change it under Profile after signing in.`,
  );
  console.log("Email notifications are off, because these people are made up. Turn them on under Settings → Notifications.");
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => db.$client.end({ timeout: 5 }));

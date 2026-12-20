import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csvSafe, parseYesNo, toMemberRows } from "@/components/team/member-csv";
import { DEFAULT_PERMISSIONS, PERMISSIONS, resolvePermissions, type PermCtx } from "@/lib/permissions";
import { resolveSettings } from "@/lib/settings";
import type { Role } from "@/lib/types";

// The services import the database module, which needs DATABASE_URL at import time.
if (!process.env.DATABASE_URL && existsSync(".env")) process.loadEnvFile(".env");
// .env may hold real XpertApi and SMTP credentials: tests must never send real messages
for (const k of ["XPERTAPI_API_KEY", "XPERTAPI_USER_ID", "XPERTAPI_SESSION", "WHATSAPP_PROVIDER", "WHATSAPP_TOKEN", "SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"])
  delete process.env[k];
const hasDb = !!process.env.DATABASE_URL;
process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused";

const roles = await import("@/server/roles");
const team = await import("@/server/team");

const settings = resolveSettings({});
const actorFor = (userId: string, role: Role, extra: Partial<PermCtx> & { workspaceId?: string } = {}) => ({
  userId,
  role,
  perms: resolvePermissions(role, settings),
  teamIds: [] as string[],
  workspaceId: "00000000-0000-0000-0000-000000000000",
  settings,
  timezone: "Asia/Kolkata",
  ...extra,
});

describe("member CSV helpers", () => {
  it("maps loose headings and splits a single name column", () => {
    const rows = toMemberRows([
      { "Full Name": "Asha  Rao Iyer", "E-mail": "A@X.test", Mobile: "98765 43210", "Reporting Manager": "b@x.test", "Task Access": "No" },
      { "First name": "Ravi", "Last name": "K", Email: "r@x.test", "Country code": "'+91" },
    ]);
    expect(rows[0]).toMatchObject({ firstName: "Asha", lastName: "Rao Iyer", email: "A@X.test", phone: "98765 43210", reportsTo: "b@x.test", taskAccess: "No" });
    expect(rows[1]).toMatchObject({ firstName: "Ravi", lastName: "K", countryCode: "+91" });
  });

  it("guards formulas but leaves plain numbers alone", () => {
    expect(csvSafe("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvSafe("@cmd")).toBe("'@cmd");
    expect(csvSafe("+91")).toBe("+91");
    expect(csvSafe("-5")).toBe("-5");
    expect(csvSafe("Asha")).toBe("Asha");
  });

  it("reads yes/no", () => {
    expect(parseYesNo("", true)).toBe(true);
    expect(parseYesNo("No", true)).toBe(false);
    expect(parseYesNo("yes", false)).toBe(true);
    expect(parseYesNo("maybe", true)).toBeNull();
  });
});

describe("role matrix", () => {
  const custom = [
    { id: "11111111-1111-4111-8111-111111111111", name: "Supervisor", baseRole: "manager" as Role },
    { id: "22222222-2222-4222-8222-222222222222", name: "Intern", baseRole: "member" as Role },
  ];

  it("stores what the editor shows: resolvePermissions reads back the same values", () => {
    const manager = { ...DEFAULT_PERMISSIONS.manager, "team.add": true, "task.delete": "team_assigned" };
    const member = { ...DEFAULT_PERMISSIONS.member, "links.delete": false };
    // effective values shown in the custom columns
    const supervisor = { ...manager, "customize.bulk_delete": true, "team.edit": "team" };
    const intern = { ...member, "task.create": false };
    const plan = roles.planMatrixSave({ manager, member, custom: { [custom[0].id]: supervisor, [custom[1].id]: intern } }, custom);

    // custom roles keep only the differences
    expect(plan.overrides[custom[0].id]).toEqual({ "customize.bulk_delete": true, "team.edit": "team" });
    expect(plan.overrides[custom[1].id]).toEqual({ "task.create": false });

    const stored = resolveSettings({ permissions: plan.permissions as never });
    expect(resolvePermissions("manager", stored)).toEqual(manager);
    expect(resolvePermissions("member", stored)).toEqual(member);
    expect(resolvePermissions("manager", stored, plan.overrides[custom[0].id])).toEqual(supervisor);
    expect(resolvePermissions("member", stored, plan.overrides[custom[1].id])).toEqual(intern);
  });

  it("rejects bad or missing values", () => {
    expect(() => roles.sanitizeFullMap({ ...DEFAULT_PERMISSIONS.manager, "team.delete": "team" }, "Manager")).toThrow();
    expect(() => roles.sanitizeFullMap({ ...DEFAULT_PERMISSIONS.manager, "task.create": "yes" }, "Manager")).toThrow();
    const { ["links.add"]: _gone, ...partial } = DEFAULT_PERMISSIONS.member;
    void _gone;
    expect(() => roles.sanitizeFullMap(partial, "Team member")).toThrow();
    expect(Object.keys(roles.sanitizeFullMap({ ...DEFAULT_PERMISSIONS.member, junk: 1 }, "x"))).toHaveLength(PERMISSIONS.length);
  });
});

describe("who may manage whom", () => {
  const admin = actorFor("a", "admin");
  const mgr = actorFor("m", "manager", { teamIds: ["r1"] });
  const mgrTeamEdit = { ...mgr, perms: { ...mgr.perms, "team.edit": "team" } };
  const mgrAllEdit = { ...mgr, perms: { ...mgr.perms, "team.edit": "all", "team.delete": "all" } };

  it("follows the scopes", () => {
    expect(team.canManageMember(admin, "team.edit", { id: "x", role: "member" })).toBe(true);
    expect(team.canManageMember(mgr, "team.edit", { id: "r1", role: "member" })).toBe(false); // default: none
    expect(team.canManageMember(mgrTeamEdit, "team.edit", { id: "r1", role: "member" })).toBe(true);
    expect(team.canManageMember(mgrTeamEdit, "team.edit", { id: "x", role: "member" })).toBe(false);
    expect(team.canManageMember(mgrTeamEdit, "team.edit", { id: "m", role: "manager" })).toBe(false); // "team" is people under me
  });

  it("never lets a non-admin manage an admin", () => {
    expect(team.canManageMember(mgrAllEdit, "team.edit", { id: "a", role: "admin" })).toBe(false);
    expect(team.canManageMember(mgrAllEdit, "team.delete", { id: "a", role: "admin" })).toBe(false);
    expect(team.canManageMember(mgrAllEdit, "team.delete", { id: "x", role: "member" })).toBe(true);
  });

  it("limits the list to my team when team.view is 'team'", () => {
    expect(team.viewableMemberIds(admin)).toBeNull();
    expect(team.viewableMemberIds({ ...mgr, perms: { ...mgr.perms, "team.view": "team" } })).toEqual(["m", "r1"]);
  });
});

// ---------------------------------------------------------------- against the dev database

describe.skipIf(!hasDb)("team services (database)", async () => {
  const { db } = await import("@/db");
  const schema = await import("@/db/schema");
  const { createTasks } = await import("@/server/tasks");
  const { eq, inArray, and, isNull } = await import("drizzle-orm");
  const RUN = Date.now().toString(36);
  const mail = (n: string) => `vt-${RUN}-${n}@example.test`;
  let ws = "";
  const ids: Record<string, string> = {};
  type A = ReturnType<typeof actorFor>;
  let admin: A;

  // no email/push deliveries from these tests (a running worker would try to send them)
  const quiet = resolveSettings({ notifyEmail: false, notifyPush: false, notifyWhatsapp: false });
  const actor = async (userId: string, role: Role, perms?: Record<string, string | boolean>): Promise<A> => ({
    ...actorFor(userId, role, { workspaceId: ws }),
    settings: quiet,
    ...(perms ? { perms } : {}),
    teamIds: await team.reportsUnder(db, ws, userId),
  });

  beforeAll(async () => {
    const [w] = await db.insert(schema.workspaces).values({ name: `vitest ${RUN}`, settings: { notifyEmail: false, notifyPush: false } }).returning();
    ws = w.id;
    const [u] = await db.insert(schema.users).values({ email: mail("boss"), firstName: "Boss", passwordHash: "x" }).returning();
    ids.boss = u.id;
    await db.insert(schema.memberships).values({ workspaceId: ws, userId: u.id, role: "admin" });
    admin = await actor(ids.boss, "admin");
  });

  afterAll(async () => {
    if (!ws) return;
    await db.delete(schema.workspaces).where(eq(schema.workspaces.id, ws));
    const all = Object.values(ids);
    if (all.length) await db.delete(schema.users).where(inArray(schema.users.id, all));
  });

  const add = async (key: string, roleKey: string, reportsTo: string | null = null, email = mail(key)) => {
    const r = await team.createMember(admin, {
      firstName: key,
      lastName: "Test",
      email,
      countryCode: "+91",
      phone: "",
      roleKey,
      reportsTo,
      taskAccess: true,
      password: "correct horse 1",
    });
    ids[key] = r.id;
    return r;
  };

  it("adds members, lower-cases email and refuses duplicates", async () => {
    await add("mgr", "manager");
    await add("ann", "member", ids.mgr, mail("Ann").toUpperCase().toLowerCase());
    await add("bob", "member", ids.mgr);
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, ids.ann));
    expect(u.email).toBe(mail("ann"));
    expect(u.passwordHash).toMatch(/^scrypt\$/);
    await expect(add("dup", "member", null, mail("ann"))).rejects.toThrow(/already a member/);
    const parsed = team.memberCreateSchema.parse({ firstName: "x", email: "  MIXED@Example.TEST ", countryCode: "91", phone: "98765-43210", roleKey: "member", password: "12345678" });
    expect(parsed.email).toBe("mixed@example.test");
    expect(parsed.countryCode).toBe("+91");
    expect(parsed.phone).toBe("9876543210");
  });

  it("prevents reporting loops", async () => {
    // ann reports to mgr; mgr can't report to ann
    const fields = { firstName: "mgr", lastName: "Test", email: mail("mgr"), countryCode: "+91", phone: "", roleKey: "manager", taskAccess: true };
    await expect(team.updateMember(admin, ids.mgr, { ...fields, reportsTo: ids.ann })).rejects.toThrow(/loop/);
    await expect(team.updateMember(admin, ids.mgr, { ...fields, reportsTo: ids.mgr })).rejects.toThrow(/themselves/);
    await team.updateMember(admin, ids.mgr, { ...fields, reportsTo: ids.boss });
  });

  it("keeps at least one admin and stops managers from granting admin", async () => {
    const self = { firstName: "Boss", lastName: "", email: mail("boss"), countryCode: "+91", phone: "", taskAccess: true, reportsTo: null };
    await expect(team.updateMember(admin, ids.boss, { ...self, roleKey: "manager" })).rejects.toThrow(/only admin/);
    await expect(team.removeMember(admin, ids.boss)).rejects.toThrow(/yourself/);
    const mgr = await actor(ids.mgr, "manager", { ...DEFAULT_PERMISSIONS.manager, "team.add": true, "team.edit": "team" });
    await expect(
      team.createMember(mgr, { firstName: "x", lastName: "", email: mail("x"), countryCode: "+91", phone: "", roleKey: "admin", reportsTo: null, taskAccess: true, password: "12345678" }),
    ).rejects.toThrow(/Only admins/);
    // a manager with team scope can edit their report but not someone outside their team
    const annFields = { firstName: "ann", lastName: "Edited", email: mail("ann"), countryCode: "+91", phone: "9876543210", roleKey: "member", reportsTo: ids.mgr, taskAccess: true };
    await team.updateMember(mgr, ids.ann, annFields);
    await expect(team.updateMember(mgr, ids.boss, { ...annFields, email: mail("boss") })).rejects.toThrow(/can't edit/);
  });

  it("reassigns open tasks and future repeats, logging each move", async () => {
    await createTasks(admin, { title: "one-off", assigneeIds: [ids.ann], dueDate: "2027-01-05", dueTime: "10:00", priority: "high" });
    await createTasks(admin, { title: "daily", assigneeIds: [ids.ann], dueDate: "2027-01-05", dueTime: "10:00", priority: "low", repeat: { kind: "daily" } });
    const done = await createTasks(admin, { title: "done", assigneeIds: [ids.ann], dueDate: "2027-01-05", dueTime: "10:00", priority: "low" });
    await db.update(schema.tasks).set({ status: "completed", completedAt: new Date() }).where(eq(schema.tasks.id, done[0].id));

    expect(await team.memberTaskSummary(admin, ids.ann)).toEqual({ openTasks: 2, repeating: 1 });
    const r = await team.reassignAllTasks(admin, ids.ann, ids.bob);
    expect(r).toMatchObject({ tasks: 2, series: 1 });
    const left = await db.select().from(schema.tasks).where(and(eq(schema.tasks.workspaceId, ws), eq(schema.tasks.assigneeId, ids.ann)));
    expect(left.map((t) => t.title)).toEqual(["done"]);
    const logs = await db
      .select()
      .from(schema.taskUpdates)
      .where(and(eq(schema.taskUpdates.workspaceId, ws), eq(schema.taskUpdates.kind, "reassigned")));
    expect(logs).toHaveLength(2);
    expect(logs[0].meta).toMatchObject({ from: ids.ann, to: ids.bob });
    const [s] = await db.select().from(schema.taskSeries).where(eq(schema.taskSeries.workspaceId, ws));
    expect(s.template.assigneeId).toBe(ids.bob);
    const notes = await db.select().from(schema.notifications).where(and(eq(schema.notifications.userId, ids.bob), eq(schema.notifications.event, "tasks_reassigned")));
    expect(notes).toHaveLength(1);
  });

  it("deletes open tasks and removes a member without touching their tasks", async () => {
    const d = await team.deleteAllTasksOf(admin, ids.bob, { stopRepeating: false });
    expect(d).toEqual({ tasks: 2, series: 0 });
    expect(await team.memberTaskSummary(admin, ids.bob)).toEqual({ openTasks: 0, repeating: 1 });

    // ann reports to mgr; removing mgr moves ann to mgr's manager (boss)
    const r = await team.removeMember(admin, ids.bob);
    expect(r.series).toBe(1);
    const [s] = await db.select().from(schema.taskSeries).where(eq(schema.taskSeries.workspaceId, ws));
    expect(s.active).toBe(false);
    const rm = await team.removeMember(admin, ids.mgr);
    expect(rm.reportsMoved).toBe(1);
    const [annM] = await db.select().from(schema.memberships).where(eq(schema.memberships.userId, ids.ann));
    expect(annM.reportsTo).toBe(ids.boss);
    const stillThere = await db.select().from(schema.tasks).where(eq(schema.tasks.assigneeId, ids.bob));
    expect(stillThere.length).toBe(2); // soft-deleted rows stay; nothing was hard-deleted

    // adding the removed member again brings them back
    const back = await add("bob", "member", null, mail("bob"));
    expect(back).toEqual({ id: ids.bob, restored: true });
    const [m] = await db.select().from(schema.memberships).where(and(eq(schema.memberships.userId, ids.bob), isNull(schema.memberships.deletedAt)));
    expect(m).toBeTruthy();
  });

  it("checks uploaded rows and adds only the good ones", async () => {
    const rows = [
      { firstName: "Cara", email: mail("cara"), role: "Manager", reportsTo: mail("boss") },
      { firstName: "Dev", email: mail("dev"), role: "team member", reportsTo: mail("cara"), phone: "98765 43210" },
      { firstName: "", email: "not-an-email", role: "Pilot" },
      { firstName: "Eve", email: mail("ann"), role: "member" }, // already a member
      { firstName: "Loop1", email: mail("l1"), reportsTo: mail("l2") },
      { firstName: "Loop2", email: mail("l2"), reportsTo: mail("l1") },
    ];
    const dry = await team.importMembers(admin, rows, { commit: false, defaultPassword: "welcome123" });
    expect(dry.results.map((r) => r.status)).toEqual(["new", "new", "error", "error", "error", "error"]);
    expect(dry.results[2].errors).toEqual(expect.arrayContaining(["First name is missing", "Email is not valid", 'Unknown role "Pilot"']));
    expect(dry.results[4].errors.join()).toMatch(/loop/);
    const res = await team.importMembers(admin, rows, { commit: true, defaultPassword: "welcome123" });
    expect(res.added).toBe(2);
    const added = await db
      .select({ email: schema.users.email, id: schema.users.id, reportsTo: schema.memberships.reportsTo, role: schema.memberships.role })
      .from(schema.users)
      .innerJoin(schema.memberships, eq(schema.memberships.userId, schema.users.id))
      .where(inArray(schema.users.email, [mail("cara"), mail("dev")]));
    for (const a of added) ids[a.email.split("-")[2].split("@")[0]] = a.id;
    const cara = added.find((a) => a.email === mail("cara"))!;
    const dev = added.find((a) => a.email === mail("dev"))!;
    expect(cara.role).toBe("manager");
    expect(dev.reportsTo).toBe(cara.id);
  });

  it("saves the matrix without clobbering other settings and custom roles round-trip", async () => {
    const r = await roles.createCustomRole(admin, { name: "Supervisor", baseRole: "manager" });
    await team.updateMember(admin, ids.ann, { firstName: "ann", lastName: "Test", email: mail("ann"), countryCode: "+91", phone: "", roleKey: r.id, reportsTo: null, taskAccess: true });
    const loaded = await roles.loadRoles(admin);
    const manager = { ...loaded.builtin.manager, "team.add": true };
    await roles.saveRoleMatrix(admin, { manager, member: loaded.builtin.member, custom: { [r.id]: { "team.edit": "all" } } });
    const [w] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, ws));
    expect(w.settings.notifyEmail).toBe(false); // untouched
    expect(w.settings.permissions?.manager?.["team.add"]).toBe(true);
    const [cr] = await db.select().from(schema.customRoles).where(eq(schema.customRoles.id, r.id));
    expect(cr.permissions).toEqual({ "team.edit": "all" });
    const eff = resolvePermissions("manager", resolveSettings(w.settings), cr.permissions);
    expect(eff["team.add"]).toBe(true); // inherited from the new Manager column
    expect(eff["team.edit"]).toBe("all");
    const [annM] = await db.select().from(schema.memberships).where(eq(schema.memberships.userId, ids.ann));
    expect(annM).toMatchObject({ role: "manager", customRoleId: r.id });

    const del = await roles.deleteCustomRole(admin, r.id);
    expect(del).toEqual({ moved: 1, baseRole: "manager" });
    const [after] = await db.select().from(schema.memberships).where(eq(schema.memberships.userId, ids.ann));
    expect(after).toMatchObject({ role: "manager", customRoleId: null });
  });
});

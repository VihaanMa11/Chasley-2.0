import { stat } from "node:fs/promises";
import { and, asc, count, eq, ilike, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db } from "@/db";
import { customRoles, memberships, sessions, taskSeries, taskUpdates, taskWatchers, tasks, users } from "@/db/schema";
import { csvSafe, MEMBER_FIELDS, MEMBER_HEADER, parseYesNo, type MemberCsvRow } from "@/components/team/member-csv";
import { hashPassword, passwordProblem, verifyPassword } from "@/lib/auth/password";
import { can, resolvePermissions, scopeOf } from "@/lib/permissions";
import { ROLE_LABEL, ROLES, type Role } from "@/lib/types";
import { ActionError, type Actor } from "./actor";
import { notifyUser, type Q } from "./notify";
import { fileUrl, resolveKey } from "./storage";

// ------------------------------------------------------------------ permissions

export type MemberTarget = { id: string; role: Role };

/**
 * May the actor edit (team.edit) or remove (team.delete) this member?
 * Scopes: all = anyone; team = people reporting to me (directly or not). Admins can only be
 * managed by admins, so a manager with a wide scope can never lock an admin out.
 */
export function canManageMember(actor: Actor, perm: "team.edit" | "team.delete", target: MemberTarget): boolean {
  const scope = scopeOf(actor, perm);
  if (scope === "none") return false;
  if (target.role === "admin" && actor.role !== "admin") return false;
  if (scope === "all") return true;
  if (scope === "team" || scope === "team_assigned") return actor.teamIds.includes(target.id);
  return false;
}

/** Who the actor may see on the team page: null = everyone, else these user ids. */
export function viewableMemberIds(actor: Actor): string[] | null {
  return scopeOf(actor, "team.view") === "all" ? null : [actor.userId, ...actor.teamIds];
}

/** Export is for people who manage members; viewers can still see the list on screen. */
export function canExportMembers(actor: Actor): boolean {
  return can(actor, "team.add") || scopeOf(actor, "team.edit") !== "none" || scopeOf(actor, "team.delete") !== "none";
}

// ------------------------------------------------------------------ helpers

const fullName = (first: string, last: string) => `${first} ${last}`.trim();

function isUniqueViolation(e: unknown): boolean {
  const code = (x: unknown) => (x && typeof x === "object" && "code" in x ? (x as { code: unknown }).code : undefined);
  return code(e) === "23505" || code((e as { cause?: unknown })?.cause) === "23505";
}

/** Everyone reporting to userId, directly or through others (not including userId). */
export async function reportsUnder(q: Q, workspaceId: string, userId: string): Promise<string[]> {
  const rows = await q.execute<{ user_id: string }>(sql`
    with recursive team as (
      select user_id from memberships
       where workspace_id = ${workspaceId} and reports_to = ${userId} and deleted_at is null
      union
      select m.user_id from memberships m join team t on m.reports_to = t.user_id
       where m.workspace_id = ${workspaceId} and m.deleted_at is null
    )
    select user_id from team where user_id <> ${userId}`);
  return rows.map((r) => r.user_id);
}

async function loadMember(q: Q, workspaceId: string, userId: string) {
  const [m] = await q
    .select({
      id: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      role: memberships.role,
      customRoleId: memberships.customRoleId,
      reportsTo: memberships.reportsTo,
      taskAccess: memberships.taskAccess,
      status: memberships.status,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId), isNull(memberships.deletedAt)));
  if (!m) throw new ActionError("That member was not found.", "not_found");
  return m;
}

async function activeAdminCount(q: Q, workspaceId: string): Promise<number> {
  const [r] = await q
    .select({ n: count() })
    .from(memberships)
    .where(
      and(
        eq(memberships.workspaceId, workspaceId),
        eq(memberships.role, "admin"),
        isNull(memberships.deletedAt),
        eq(memberships.status, "active"),
      ),
    );
  return r.n;
}

type ResolvedRole = { role: Role; customRoleId: string | null; label: string; customPerms: Record<string, string | boolean> | null };

/** A role key is "admin" | "manager" | "member" or a custom role id. Custom roles keep their base role in memberships.role. */
async function resolveRoleKey(q: Q, workspaceId: string, key: string): Promise<ResolvedRole> {
  if ((ROLES as readonly string[]).includes(key)) return { role: key as Role, customRoleId: null, label: ROLE_LABEL[key as Role], customPerms: null };
  if (z.uuid().safeParse(key).success) {
    const [r] = await q
      .select()
      .from(customRoles)
      .where(and(eq(customRoles.id, key), eq(customRoles.workspaceId, workspaceId)));
    if (r) return { role: r.baseRole, customRoleId: r.id, label: r.name, customPerms: r.permissions };
  }
  throw new ActionError("Pick a valid role.");
}

/** Stop people handing out more power than they hold. */
function grantProblem(actor: Actor, r: ResolvedRole): string | null {
  if (r.role === "admin" && actor.role !== "admin") return "Only admins can make someone an admin.";
  const perms = resolvePermissions(r.role, actor.settings, r.customPerms);
  if (perms["customize.settings"] === true && !can(actor, "customize.settings"))
    return `You can't give the ${r.label} role: it can change workspace settings.`;
  return null;
}

async function checkReportsTo(q: Q, workspaceId: string, userId: string | null, reportsTo: string | null) {
  if (!reportsTo) return;
  if (reportsTo === userId) throw new ActionError("Someone can't report to themselves.");
  const [m] = await q
    .select({ id: memberships.userId })
    .from(memberships)
    .where(
      and(
        eq(memberships.workspaceId, workspaceId),
        eq(memberships.userId, reportsTo),
        isNull(memberships.deletedAt),
        eq(memberships.status, "active"),
      ),
    );
  if (!m) throw new ActionError("Pick an active member as the reporting manager.");
  if (userId && (await reportsUnder(q, workspaceId, userId)).includes(reportsTo))
    throw new ActionError("That manager already reports to this person, which would make a loop. Pick someone else.");
}

const PHONE_STRIP = /[\s().-]/g;

// ------------------------------------------------------------------ validation

export const memberFieldsSchema = z.object({
  firstName: z.string().trim().min(1, "Enter a first name").max(60),
  lastName: z.string().trim().max(60).default(""),
  email: z.string().trim().toLowerCase().max(200).pipe(z.email("Enter a valid email")),
  countryCode: z
    .string()
    .trim()
    .transform((s) => (s && !s.startsWith("+") ? `+${s}` : s || "+91"))
    .pipe(z.string().regex(/^\+\d{1,4}$/, "Use a country code like +91")),
  phone: z
    .string()
    .trim()
    .transform((s) => s.replace(PHONE_STRIP, ""))
    .pipe(z.string().regex(/^(\d{6,15})?$/, "Enter the phone number as 6 to 15 digits"))
    .default(""),
  roleKey: z.string().min(1, "Pick a role").max(64),
  reportsTo: z.uuid().nullable().default(null),
  taskAccess: z.boolean().default(true),
});
export const memberCreateSchema = memberFieldsSchema.extend({ password: z.string().max(200) });
export type MemberFields = z.infer<typeof memberFieldsSchema>;
export type MemberCreate = z.infer<typeof memberCreateSchema>;

// ------------------------------------------------------------------ list

export type MemberFilters = { role?: string; manager?: string; access?: "yes" | "no"; q?: string };

export function parseMemberFilters(sp: Record<string, string | string[] | undefined>): MemberFilters {
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
  };
  const access = one("access");
  return {
    role: one("role"),
    manager: one("manager"),
    access: access === "yes" || access === "no" ? access : undefined,
    q: one("q")?.slice(0, 100),
  };
}

export type MemberRow = {
  id: string;
  firstName: string;
  lastName: string;
  name: string;
  email: string;
  countryCode: string;
  phone: string | null;
  avatarUrl: string | null;
  role: Role;
  customRoleId: string | null;
  customRoleName: string | null;
  reportsTo: string | null;
  reportsToName: string | null;
  reportsToEmail: string | null;
  taskAccess: boolean;
  status: string;
  lastLoginAt: Date | null;
};

export async function listMembers(actor: Actor, f: MemberFilters = {}): Promise<MemberRow[]> {
  const mgr = alias(users, "mgr");
  const conds: SQL[] = [eq(memberships.workspaceId, actor.workspaceId), isNull(memberships.deletedAt)];
  const visible = viewableMemberIds(actor);
  if (visible) conds.push(inArray(memberships.userId, visible));
  if (f.role) {
    if ((ROLES as readonly string[]).includes(f.role)) conds.push(eq(memberships.role, f.role as Role), isNull(memberships.customRoleId));
    else if (z.uuid().safeParse(f.role).success) conds.push(eq(memberships.customRoleId, f.role));
  }
  if (f.manager === "none") conds.push(isNull(memberships.reportsTo));
  else if (f.manager && z.uuid().safeParse(f.manager).success) conds.push(eq(memberships.reportsTo, f.manager));
  if (f.access) conds.push(eq(memberships.taskAccess, f.access === "yes"));
  if (f.q) {
    const like = `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    conds.push(
      or(
        ilike(sql`${users.firstName} || ' ' || ${users.lastName}`, like),
        ilike(users.email, like),
        ilike(sql`coalesce(${users.phone}, '')`, like),
      )!,
    );
  }
  const rows = await db
    .select({
      id: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      countryCode: users.countryCode,
      phone: users.phone,
      avatarUrl: users.avatarUrl,
      role: memberships.role,
      customRoleId: memberships.customRoleId,
      customRoleName: customRoles.name,
      reportsTo: memberships.reportsTo,
      mgrFirst: mgr.firstName,
      mgrLast: mgr.lastName,
      reportsToEmail: mgr.email,
      taskAccess: memberships.taskAccess,
      status: memberships.status,
      lastLoginAt: users.lastLoginAt,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .leftJoin(mgr, eq(mgr.id, memberships.reportsTo))
    .leftJoin(customRoles, eq(customRoles.id, memberships.customRoleId))
    .where(and(...conds))
    .orderBy(asc(sql`lower(${users.firstName})`), asc(sql`lower(${users.lastName})`));
  return rows.map(({ mgrFirst, mgrLast, ...r }) => ({
    ...r,
    name: fullName(r.firstName, r.lastName),
    reportsToName: r.reportsTo && mgrFirst !== null ? fullName(mgrFirst, mgrLast ?? "") : null,
  }));
}

export async function memberCounts(workspaceId: string) {
  const [r] = await db
    .select({
      active: sql<number>`count(*) filter (where ${memberships.status} = 'active')::int`,
      withTaskAccess: sql<number>`count(*) filter (where ${memberships.status} = 'active' and ${memberships.taskAccess})::int`,
    })
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), isNull(memberships.deletedAt)));
  return r;
}

export async function listCustomRoleOptions(workspaceId: string) {
  return db
    .select({ id: customRoles.id, name: customRoles.name, baseRole: customRoles.baseRole })
    .from(customRoles)
    .where(eq(customRoles.workspaceId, workspaceId))
    .orderBy(asc(sql`lower(${customRoles.name})`));
}

// ------------------------------------------------------------------ create / edit

/** Add a member, or bring back someone who was removed earlier (same email). */
export async function createMember(actor: Actor, input: MemberCreate) {
  if (!can(actor, "team.add")) throw new ActionError("You don't have permission to add members.", "forbidden");
  const pw = passwordProblem(input.password);
  if (pw) throw new ActionError(pw);
  const passwordHash = await hashPassword(input.password);
  try {
    return await db.transaction(async (tx) => {
      const ws = actor.workspaceId;
      const role = await resolveRoleKey(tx, ws, input.roleKey);
      const problem = grantProblem(actor, role);
      if (problem) throw new ActionError(problem, "forbidden");

      const [existing] = await tx.select({ id: users.id }).from(users).where(eq(users.email, input.email));
      const profile = {
        firstName: input.firstName,
        lastName: input.lastName,
        countryCode: input.countryCode,
        phone: input.phone || null,
        passwordHash,
      };
      const access = {
        role: role.role,
        customRoleId: role.customRoleId,
        reportsTo: input.reportsTo,
        taskAccess: input.taskAccess,
        status: "active",
      };
      if (existing) {
        const [m] = await tx
          .select({ deletedAt: memberships.deletedAt })
          .from(memberships)
          .where(and(eq(memberships.workspaceId, ws), eq(memberships.userId, existing.id)));
        if (!m) throw new ActionError("That email is already used by another account.");
        if (!m.deletedAt) throw new ActionError("Someone with that email is already a member.");
        await checkReportsTo(tx, ws, existing.id, input.reportsTo);
        await tx.update(users).set(profile).where(eq(users.id, existing.id));
        await tx
          .update(memberships)
          .set({ ...access, deletedAt: null })
          .where(and(eq(memberships.workspaceId, ws), eq(memberships.userId, existing.id)));
        await tx.delete(sessions).where(eq(sessions.userId, existing.id));
        return { id: existing.id, restored: true };
      }
      await checkReportsTo(tx, ws, null, input.reportsTo);
      const [u] = await tx
        .insert(users)
        .values({ email: input.email, ...profile })
        .returning({ id: users.id });
      await tx.insert(memberships).values({ workspaceId: ws, userId: u.id, ...access });
      return { id: u.id, restored: false };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new ActionError("Someone with that email already exists.");
    throw e;
  }
}

export async function updateMember(actor: Actor, userId: string, input: MemberFields) {
  try {
    return await db.transaction(async (tx) => {
      const ws = actor.workspaceId;
      const target = await loadMember(tx, ws, userId);
      if (!canManageMember(actor, "team.edit", target)) throw new ActionError("You can't edit this member.", "forbidden");

      const role = await resolveRoleKey(tx, ws, input.roleKey);
      const roleChanged = role.role !== target.role || role.customRoleId !== target.customRoleId;
      if (roleChanged) {
        if (target.id === actor.userId && actor.role !== "admin") throw new ActionError("You can't change your own role.", "forbidden");
        const problem = grantProblem(actor, role);
        if (problem) throw new ActionError(problem, "forbidden");
        if (target.role === "admin" && role.role !== "admin" && (await activeAdminCount(tx, ws)) <= 1)
          throw new ActionError(`${fullName(target.firstName, target.lastName)} is the only admin. Make someone else an admin first.`);
      }
      if (input.email !== target.email) {
        const [taken] = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.email, input.email), ne(users.id, target.id)));
        if (taken) throw new ActionError("Someone with that email already exists.");
      }
      if (input.reportsTo !== target.reportsTo) await checkReportsTo(tx, ws, target.id, input.reportsTo);

      await tx
        .update(users)
        .set({
          firstName: input.firstName,
          lastName: input.lastName,
          email: input.email,
          countryCode: input.countryCode,
          phone: input.phone || null,
        })
        .where(eq(users.id, target.id));
      await tx
        .update(memberships)
        .set({ role: role.role, customRoleId: role.customRoleId, reportsTo: input.reportsTo, taskAccess: input.taskAccess })
        .where(and(eq(memberships.workspaceId, ws), eq(memberships.userId, target.id)));
      return { id: target.id };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new ActionError("Someone with that email already exists.");
    throw e;
  }
}

/** The admin sets a new password; the member is signed out everywhere. */
export async function resetMemberPassword(actor: Actor, userId: string, password: string) {
  if (userId === actor.userId) throw new ActionError("Change your own password from your profile.");
  const pw = passwordProblem(password);
  if (pw) throw new ActionError(pw);
  const target = await loadMember(db, actor.workspaceId, userId);
  if (!canManageMember(actor, "team.edit", target)) throw new ActionError("You can't change this member's password.", "forbidden");
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, target.id));
    // same as destroyAllSessionsFor(), inside the transaction (services stay free of Next.js imports)
    await tx.delete(sessions).where(eq(sessions.userId, target.id));
  });
  return { name: fullName(target.firstName, target.lastName) };
}

// ------------------------------------------------------------------ tasks of a member

const openTasksOf = (workspaceId: string, userId: string) =>
  and(
    eq(tasks.workspaceId, workspaceId),
    eq(tasks.assigneeId, userId),
    ne(tasks.status, "completed"),
    isNull(tasks.deletedAt),
  )!;

const activeSeriesOf = (workspaceId: string, userId: string) =>
  and(eq(taskSeries.workspaceId, workspaceId), eq(taskSeries.active, true), sql`${taskSeries.template}->>'assigneeId' = ${userId}`)!;

/** Counts for the confirm dialogs: open (not completed, not deleted) tasks and active repeats. */
export async function memberTaskSummary(actor: Actor, userId: string) {
  const target = await loadMember(db, actor.workspaceId, userId);
  if (!canManageMember(actor, "team.edit", target) && !canManageMember(actor, "team.delete", target))
    throw new ActionError("You can't manage this member.", "forbidden");
  const [[t], [s]] = await Promise.all([
    db.select({ n: count() }).from(tasks).where(openTasksOf(actor.workspaceId, userId)),
    db.select({ n: count() }).from(taskSeries).where(activeSeriesOf(actor.workspaceId, userId)),
  ]);
  return { openTasks: t.n, repeating: s.n };
}

/** Move every open task (and future repeats) from one person to another. */
export async function reassignAllTasks(actor: Actor, fromId: string, toId: string) {
  if (fromId === toId) throw new ActionError("Pick someone else to take over the tasks.");
  const ws = actor.workspaceId;
  return db.transaction(async (tx) => {
    const from = await loadMember(tx, ws, fromId);
    if (!canManageMember(actor, "team.edit", from)) throw new ActionError("You can't reassign this member's tasks.", "forbidden");
    if (scopeOf(actor, "team.edit") !== "all" && toId !== actor.userId && !actor.teamIds.includes(toId))
      throw new ActionError("You can only hand tasks to yourself or people in your team.", "forbidden");
    const to = await loadMember(tx, ws, toId);
    if (to.status !== "active") throw new ActionError("Pick an active member.");
    if (!to.taskAccess) throw new ActionError(`${fullName(to.firstName, to.lastName)} doesn't have task access.`);

    const open = await tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(openTasksOf(ws, fromId))
      .for("update");
    const ids = open.map((t) => t.id);
    const now = new Date();
    if (ids.length) {
      await tx.update(tasks).set({ assigneeId: toId, updatedAt: now }).where(inArray(tasks.id, ids));
      // the new assignee no longer needs to be "in loop" on their own tasks
      await tx.delete(taskWatchers).where(and(inArray(taskWatchers.taskId, ids), eq(taskWatchers.userId, toId)));
      await tx.insert(taskUpdates).values(
        ids.map((taskId) => ({
          workspaceId: ws,
          taskId,
          authorId: actor.userId,
          kind: "reassigned" as const,
          meta: { changed: ["assignee"], from: fromId, to: toId, bulk: true },
        })),
      );
    }
    const series = await tx
      .update(taskSeries)
      .set({ template: sql`jsonb_set(${taskSeries.template}, '{assigneeId}', to_jsonb(${toId}::text))` })
      .where(activeSeriesOf(ws, fromId))
      .returning({ id: taskSeries.id });

    if ((ids.length || series.length) && toId !== actor.userId) {
      const [me] = await tx.select({ f: users.firstName, l: users.lastName }).from(users).where(eq(users.id, actor.userId));
      const parts = [ids.length ? `${ids.length} open task${ids.length === 1 ? "" : "s"}` : "", series.length ? `${series.length} repeating task${series.length === 1 ? "" : "s"}` : ""].filter(Boolean);
      await notifyUser(tx, {
        settings: actor.settings,
        workspaceId: ws,
        userId: toId,
        event: "tasks_reassigned",
        title: `${parts.join(" and ")} moved to you`,
        body: `From ${fullName(from.firstName, from.lastName)}, by ${me ? fullName(me.f, me.l) : "an admin"}`,
        channels: actor.settings.channelMatrix.task_created ?? [],
        url: `${process.env.APP_URL ?? ""}/tasks/my`,
      });
    }
    return { tasks: ids.length, series: series.length, toName: fullName(to.firstName, to.lastName) };
  });
}

/** Soft-delete a member's open tasks; optionally stop their repeating tasks too. */
export async function deleteAllTasksOf(actor: Actor, userId: string, opts: { stopRepeating: boolean }) {
  const ws = actor.workspaceId;
  return db.transaction(async (tx) => {
    const target = await loadMember(tx, ws, userId);
    if (!canManageMember(actor, "team.delete", target)) throw new ActionError("You can't delete this member's tasks.", "forbidden");
    const now = new Date();
    const rows = await tx
      .update(tasks)
      .set({ deletedAt: now, deletedBy: actor.userId, updatedAt: now })
      .where(openTasksOf(ws, userId))
      .returning({ id: tasks.id });
    if (rows.length)
      await tx
        .insert(taskUpdates)
        .values(rows.map((t) => ({ workspaceId: ws, taskId: t.id, authorId: actor.userId, kind: "deleted" as const, meta: { bulk: true } })));
    let series = 0;
    if (opts.stopRepeating) {
      const s = await tx.update(taskSeries).set({ active: false }).where(activeSeriesOf(ws, userId)).returning({ id: taskSeries.id });
      series = s.length;
    }
    return { tasks: rows.length, series };
  });
}

/**
 * Remove a member: they lose access at once (membership soft-deleted, sessions ended).
 * Their tasks stay as they are. Their repeating tasks stop making new copies, so nothing new
 * lands on someone who has left; reassign first to keep that work going. People who reported
 * to them now report to their manager.
 */
export async function removeMember(actor: Actor, userId: string) {
  if (userId === actor.userId) throw new ActionError("You can't remove yourself.");
  const ws = actor.workspaceId;
  return db.transaction(async (tx) => {
    const target = await loadMember(tx, ws, userId);
    if (!canManageMember(actor, "team.delete", target)) throw new ActionError("You can't remove this member.", "forbidden");
    if (target.role === "admin" && (await activeAdminCount(tx, ws)) <= 1)
      throw new ActionError("You can't remove the only admin.");
    await tx
      .update(memberships)
      .set({ deletedAt: new Date() })
      .where(and(eq(memberships.workspaceId, ws), eq(memberships.userId, userId)));
    const moved = await tx
      .update(memberships)
      .set({ reportsTo: target.reportsTo })
      .where(and(eq(memberships.workspaceId, ws), eq(memberships.reportsTo, userId), isNull(memberships.deletedAt)))
      .returning({ id: memberships.userId });
    const series = await tx.update(taskSeries).set({ active: false }).where(activeSeriesOf(ws, userId)).returning({ id: taskSeries.id });
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    return { name: fullName(target.firstName, target.lastName), series: series.length, reportsMoved: moved.length };
  });
}

// ------------------------------------------------------------------ CSV export / import

export function membersToCsvRows(rows: MemberRow[]): string[][] {
  const header = MEMBER_FIELDS.filter((f) => f !== "password").map((f) => MEMBER_HEADER[f]);
  return [
    header,
    ...rows.map((r) =>
      [
        r.firstName,
        r.lastName,
        r.email,
        r.countryCode,
        r.phone ?? "",
        r.customRoleName ?? ROLE_LABEL[r.role],
        r.reportsToEmail ?? "",
        r.taskAccess ? "Yes" : "No",
      ].map(csvSafe),
    ),
  ];
}

export type ImportRowResult = {
  line: number;
  name: string;
  email: string;
  role: string;
  reportsTo: string;
  status: "new" | "readd" | "error";
  errors: string[];
};

type Planned = ImportRowResult & {
  firstName: string;
  lastName: string;
  countryCode: string;
  phone: string;
  resolved: ResolvedRole | null;
  taskAccess: boolean;
  password: string;
  existingId: string | null;
  ref: { kind: "member"; id: string } | { kind: "row"; index: number } | null;
};

const BUILTIN_ROLE_NAMES: Record<string, Role> = {
  admin: "admin",
  administrator: "admin",
  manager: "manager",
  member: "member",
  teammember: "member",
  employee: "member",
  staff: "member",
};

/**
 * Validate (and, with commit, add) members from a CSV upload. Every row gets a result with its
 * problems; commit adds only the rows without problems, in one transaction.
 */
export async function importMembers(
  actor: Actor,
  rows: MemberCsvRow[],
  opts: { commit: boolean; defaultPassword?: string },
): Promise<{ results: ImportRowResult[]; added: number }> {
  if (!can(actor, "team.add")) throw new ActionError("You don't have permission to add members.", "forbidden");
  if (!rows.length) throw new ActionError("The file has no member rows.");
  if (rows.length > 500) throw new ActionError("Upload up to 500 members at a time.");
  const ws = actor.workspaceId;
  const roles = await db.select().from(customRoles).where(eq(customRoles.workspaceId, ws));
  const customByName = new Map(roles.map((r) => [r.name.trim().toLowerCase(), r]));
  const clean = (s: string | undefined) => (s ?? "").trim();
  const lower = (s: string | undefined) => clean(s).toLowerCase();

  const emails = [...new Set(rows.flatMap((r) => [lower(r.email), lower(r.reportsTo)]).filter(Boolean))].slice(0, 2000);
  const known = emails.length
    ? await db
        .select({ id: users.id, email: users.email, inWs: memberships.userId, deletedAt: memberships.deletedAt, status: memberships.status })
        .from(users)
        .leftJoin(memberships, and(eq(memberships.userId, users.id), eq(memberships.workspaceId, ws)))
        .where(inArray(users.email, emails))
    : [];
  const byEmail = new Map(known.map((k) => [k.email, k]));
  const firstRowOf = new Map<string, number>();
  rows.forEach((r, i) => {
    const e = lower(r.email);
    if (e && !firstRowOf.has(e)) firstRowOf.set(e, i);
  });

  const plan: Planned[] = rows.map((r, i) => {
    const errors: string[] = [];
    const firstName = clean(r.firstName).slice(0, 60);
    const lastName = clean(r.lastName).slice(0, 60);
    const email = lower(r.email);
    if (!firstName) errors.push("First name is missing");
    if (!email) errors.push("Email is missing");
    else if (!z.email().safeParse(email).success || email.length > 200) errors.push("Email is not valid");
    else if (firstRowOf.get(email) !== i) errors.push(`Same email as line ${firstRowOf.get(email)! + 2}`);

    let status: Planned["status"] = "new";
    let existingId: string | null = null;
    const ex = email ? byEmail.get(email) : undefined;
    if (ex) {
      if (ex.inWs && !ex.deletedAt) errors.push("Already a member");
      else if (ex.inWs) {
        status = "readd";
        existingId = ex.id;
      } else errors.push("Email is used by another account");
    }

    let countryCode = clean(r.countryCode).replace(/\s/g, "") || "+91";
    if (!countryCode.startsWith("+")) countryCode = `+${countryCode}`;
    if (!/^\+\d{1,4}$/.test(countryCode)) errors.push("Country code should look like +91");
    const phone = clean(r.phone).replace(PHONE_STRIP, "");
    if (phone && !/^\d{6,15}$/.test(phone)) errors.push("Phone should be 6 to 15 digits");

    const roleName = clean(r.role) || "Team member";
    let resolved: ResolvedRole | null = null;
    const builtin = BUILTIN_ROLE_NAMES[roleName.toLowerCase().replace(/[^a-z]/g, "")];
    const custom = customByName.get(roleName.toLowerCase());
    if (custom) resolved = { role: custom.baseRole, customRoleId: custom.id, label: custom.name, customPerms: custom.permissions };
    else if (builtin) resolved = { role: builtin, customRoleId: null, label: ROLE_LABEL[builtin], customPerms: null };
    else errors.push(`Unknown role "${roleName}"`);
    const grant = resolved && grantProblem(actor, resolved);
    if (grant) errors.push(grant);

    const access = parseYesNo(r.taskAccess, true);
    if (access === null) errors.push("Task access should be Yes or No");
    const password = clean(r.password) || opts.defaultPassword || "";
    if (!password) errors.push("Password is missing");
    else {
      const p = passwordProblem(password);
      if (p) errors.push(`Password: ${p}`);
    }

    const refEmail = lower(r.reportsTo);
    let ref: Planned["ref"] = null;
    if (refEmail) {
      const m = byEmail.get(refEmail);
      if (refEmail === email) errors.push("Can't report to themselves");
      else if (firstRowOf.has(refEmail)) ref = { kind: "row", index: firstRowOf.get(refEmail)! };
      else if (m?.inWs && !m.deletedAt && m.status === "active") ref = { kind: "member", id: m.id };
      else errors.push(`No member with email ${refEmail}`);
    }

    return {
      line: i + 2,
      name: fullName(firstName, lastName),
      email,
      role: resolved?.label ?? roleName,
      reportsTo: refEmail,
      status,
      errors,
      firstName,
      lastName,
      countryCode,
      phone,
      resolved,
      taskAccess: access ?? true,
      password,
      existingId,
      ref,
    };
  });

  // reporting loops among the new rows
  plan.forEach((p, i) => {
    const seen = new Set<number>([i]);
    let cur = p.ref;
    while (cur?.kind === "row") {
      if (seen.has(cur.index)) {
        if (cur.index === i) p.errors.push("Reporting managers form a loop");
        break;
      }
      seen.add(cur.index);
      cur = plan[cur.index].ref;
    }
  });
  // a row whose manager row can't be added can't be added either
  for (let changed = true; changed; ) {
    changed = false;
    for (const p of plan) {
      if (p.errors.length || p.ref?.kind !== "row") continue;
      const m = plan[p.ref.index];
      if (m.errors.length) {
        p.errors.push(`Their manager (line ${m.line}) can't be added`);
        changed = true;
      }
    }
  }
  for (const p of plan) if (p.errors.length) p.status = "error";
  const results: ImportRowResult[] = plan.map(({ line, name, email, role, reportsTo, status, errors }) => ({
    line,
    name,
    email,
    role,
    reportsTo,
    status,
    errors,
  }));
  if (!opts.commit) return { results, added: 0 };

  const ok = plan.filter((p) => !p.errors.length);
  if (!ok.length) throw new ActionError("None of the rows can be added. Fix the file and try again.");
  const hashes = await Promise.all(ok.map((p) => hashPassword(p.password)));
  try {
    await db.transaction(async (tx) => {
      const idOf = new Map<Planned, string>();
      for (const [k, p] of ok.entries()) {
        const profile = {
          firstName: p.firstName,
          lastName: p.lastName,
          countryCode: p.countryCode,
          phone: p.phone || null,
          passwordHash: hashes[k],
        };
        const access = {
          role: p.resolved!.role,
          customRoleId: p.resolved!.customRoleId,
          taskAccess: p.taskAccess,
          status: "active",
          reportsTo: null,
        };
        if (p.existingId) {
          await tx.update(users).set(profile).where(eq(users.id, p.existingId));
          await tx
            .update(memberships)
            .set({ ...access, deletedAt: null })
            .where(and(eq(memberships.workspaceId, ws), eq(memberships.userId, p.existingId)));
          await tx.delete(sessions).where(eq(sessions.userId, p.existingId));
          idOf.set(p, p.existingId);
        } else {
          const [u] = await tx
            .insert(users)
            .values({ email: p.email, ...profile })
            .returning({ id: users.id });
          await tx.insert(memberships).values({ workspaceId: ws, userId: u.id, ...access });
          idOf.set(p, u.id);
        }
      }
      for (const p of ok) {
        if (!p.ref) continue;
        const managerId = p.ref.kind === "member" ? p.ref.id : idOf.get(plan[p.ref.index]);
        if (!managerId) continue;
        await tx
          .update(memberships)
          .set({ reportsTo: managerId })
          .where(and(eq(memberships.workspaceId, ws), eq(memberships.userId, idOf.get(p)!)));
      }
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new ActionError("Someone in the file was added meanwhile. Check the file again.");
    throw e;
  }
  return { results, added: ok.length };
}

// ------------------------------------------------------------------ my profile

export const profileSchema = memberFieldsSchema.pick({ firstName: true, lastName: true, countryCode: true, phone: true });

export async function updateOwnProfile(actor: Actor, input: z.infer<typeof profileSchema>) {
  await db
    .update(users)
    .set({ firstName: input.firstName, lastName: input.lastName, countryCode: input.countryCode, phone: input.phone || null })
    .where(eq(users.id, actor.userId));
}

const AVATAR_EXT = /\.(png|jpe?g|gif|webp)$/i;

/** Point my avatar at an uploaded image in this workspace's storage (or clear it). */
export async function setOwnAvatar(actor: Actor, storageKey: string | null) {
  if (storageKey === null) {
    await db.update(users).set({ avatarUrl: null }).where(eq(users.id, actor.userId));
    return null;
  }
  if (!storageKey.startsWith(`${actor.workspaceId}/`) || !AVATAR_EXT.test(storageKey))
    throw new ActionError("Upload a PNG, JPG, GIF or WebP image.");
  const full = resolveKey(storageKey);
  const info = full ? await stat(full).catch(() => null) : null;
  if (!info?.isFile()) throw new ActionError("That upload was not found. Try again.");
  const url = fileUrl(storageKey);
  await db.update(users).set({ avatarUrl: url }).where(eq(users.id, actor.userId));
  return url;
}

/** Change my password after checking the current one; every other session is ended. */
export async function changeOwnPassword(actor: Actor, current: string, next: string, keepSessionId: string | null) {
  const [u] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, actor.userId));
  if (!(await verifyPassword(current, u?.hash))) throw new ActionError("Your current password is not right.");
  const p = passwordProblem(next);
  if (p) throw new ActionError(p);
  if (next === current) throw new ActionError("Pick a password different from the current one.");
  const passwordHash = await hashPassword(next);
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, actor.userId));
    await tx
      .delete(sessions)
      .where(and(eq(sessions.userId, actor.userId), keepSessionId ? ne(sessions.id, keepSessionId) : undefined));
  });
}

/** End every session of mine except the one making the request. Returns how many were ended. */
export async function signOutOtherSessions(actor: Actor, keepSessionId: string | null): Promise<number> {
  const gone = await db
    .delete(sessions)
    .where(and(eq(sessions.userId, actor.userId), keepSessionId ? ne(sessions.id, keepSessionId) : undefined))
    .returning({ id: sessions.id });
  return gone.length;
}

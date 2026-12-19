import { and, asc, count, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { customRoles, memberships, workspaces } from "@/db/schema";
import { can, DEFAULT_PERMISSIONS, PERMISSIONS, resolvePermissions } from "@/lib/permissions";
import { resolveSettings } from "@/lib/settings";
import { ROLE_LABEL, type Role } from "@/lib/types";
import { ActionError, type Actor } from "./actor";

export type PermMap = Record<string, string | boolean>;
/** Roles whose column can be edited. Admin always has full access and is never stored. */
export const EDITABLE_ROLES = ["manager", "member"] as const;
export type EditableRole = (typeof EDITABLE_ROLES)[number];
/** Custom roles start from one of these. */
export const CUSTOM_BASES = ["manager", "member"] as const;

const DEF = new Map(PERMISSIONS.map((p) => [p.key, p]));

function assertAdminish(actor: Actor) {
  if (!can(actor, "customize.settings")) throw new ActionError("You don't have permission to change roles.", "forbidden");
}

// ------------------------------------------------------------------ pure helpers (unit-tested)

/** Is this a valid value for that permission? */
export function validValue(key: string, v: unknown): boolean {
  const d = DEF.get(key);
  if (!d) return false;
  return d.type === "bool" ? typeof v === "boolean" : typeof v === "string" && (d.options as string[]).includes(v);
}

/** A complete map for a built-in role: every permission, each with a valid value. */
export function sanitizeFullMap(input: Record<string, unknown>, label: string): PermMap {
  const out: PermMap = {};
  for (const p of PERMISSIONS) {
    const v = input[p.key];
    if (!validValue(p.key, v)) throw new ActionError(`${label}: "${p.area} – ${p.label}" has an invalid value.`);
    out[p.key] = v as string | boolean;
  }
  return out;
}

/** Overrides for a custom role: only keys that differ from its base role's effective values. */
export function normalizeOverrides(input: Record<string, unknown>, base: PermMap, label: string): PermMap {
  const out: PermMap = {};
  for (const [k, v] of Object.entries(input)) {
    if (!DEF.has(k)) continue; // ignore unknown keys from old data
    if (!validValue(k, v)) throw new ActionError(`${label}: "${DEF.get(k)!.label}" has an invalid value.`);
    if (base[k] !== v) out[k] = v as string | boolean;
  }
  return out;
}

export type MatrixInput = {
  manager: Record<string, unknown>;
  member: Record<string, unknown>;
  /** custom role id → overrides on top of its base role */
  custom: Record<string, Record<string, unknown>>;
};

/**
 * Work out what to store: full maps for Manager and Team member (into workspaces.settings.permissions)
 * and minimal overrides for each custom role. resolvePermissions() then reads back exactly the
 * values shown in the editor.
 */
export function planMatrixSave(input: MatrixInput, roles: { id: string; name: string; baseRole: Role }[]) {
  const permissions = {
    manager: sanitizeFullMap(input.manager, ROLE_LABEL.manager),
    member: sanitizeFullMap(input.member, ROLE_LABEL.member),
  };
  const overrides: Record<string, PermMap> = {};
  for (const r of roles) {
    const given = input.custom[r.id];
    if (!given) continue;
    const base = resolvePermissions(r.baseRole, { permissions: permissions as Record<Role, PermMap> }, null);
    overrides[r.id] = normalizeOverrides(given, base, r.name);
  }
  return { permissions, overrides };
}

// ------------------------------------------------------------------ read

export type RolesData = {
  builtin: Record<Role, PermMap>;
  custom: { id: string; name: string; baseRole: Role; overrides: PermMap; members: number }[];
};

export async function loadRoles(actor: Actor): Promise<RolesData> {
  assertAdminish(actor);
  const [ws] = await db.select({ settings: workspaces.settings }).from(workspaces).where(eq(workspaces.id, actor.workspaceId));
  const settings = resolveSettings(ws?.settings);
  const builtin = {
    // locked: admins always have full access (saving clears any stored admin overrides)
    admin: resolvePermissions("admin", { permissions: { ...settings.permissions, admin: DEFAULT_PERMISSIONS.admin } }),
    manager: resolvePermissions("manager", settings),
    member: resolvePermissions("member", settings),
  };
  const rows = await db
    .select({
      id: customRoles.id,
      name: customRoles.name,
      baseRole: customRoles.baseRole,
      permissions: customRoles.permissions,
      members: sql<number>`(select count(*)::int from ${memberships} m where m.custom_role_id = ${customRoles.id} and m.deleted_at is null)`,
    })
    .from(customRoles)
    .where(eq(customRoles.workspaceId, actor.workspaceId))
    .orderBy(asc(customRoles.createdAt));
  return {
    builtin,
    custom: rows.map((r) => ({
      id: r.id,
      name: r.name,
      baseRole: r.baseRole,
      // drop anything stale so the editor only shows real differences
      overrides: Object.fromEntries(Object.entries(r.permissions ?? {}).filter(([k, v]) => validValue(k, v) && builtin[r.baseRole][k] !== v)),
      members: r.members,
    })),
  };
}

// ------------------------------------------------------------------ write

export async function saveRoleMatrix(actor: Actor, input: MatrixInput) {
  assertAdminish(actor);
  return db.transaction(async (tx) => {
    const roles = await tx
      .select({ id: customRoles.id, name: customRoles.name, baseRole: customRoles.baseRole })
      .from(customRoles)
      .where(eq(customRoles.workspaceId, actor.workspaceId));
    const unknown = Object.keys(input.custom).filter((id) => !roles.some((r) => r.id === id));
    if (unknown.length) throw new ActionError("A custom role was deleted meanwhile. Reload the page.");
    const plan = planMatrixSave(input, roles);
    // merge into the jsonb so other settings keys stay as they are; admin is never stored (always full access)
    await tx
      .update(workspaces)
      .set({
        settings: sql`coalesce(${workspaces.settings}, '{}'::jsonb) || jsonb_build_object('permissions', ${JSON.stringify(plan.permissions)}::jsonb)`,
      })
      .where(eq(workspaces.id, actor.workspaceId));
    for (const [id, perms] of Object.entries(plan.overrides))
      await tx
        .update(customRoles)
        .set({ permissions: perms })
        .where(and(eq(customRoles.id, id), eq(customRoles.workspaceId, actor.workspaceId)));
    return plan;
  });
}

export const customRoleSchema = z.object({
  name: z.string().trim().min(2, "Give the role a name").max(40, "Keep the name under 40 characters"),
  baseRole: z.enum(CUSTOM_BASES),
});

async function assertNameFree(actor: Actor, name: string, exceptId?: string) {
  const n = name.trim().toLowerCase();
  if (Object.values(ROLE_LABEL).some((l) => l.toLowerCase() === n) || ["member", "admin", "manager"].includes(n))
    throw new ActionError("That name is taken by a built-in role.");
  const [dup] = await db
    .select({ id: customRoles.id })
    .from(customRoles)
    .where(
      and(
        eq(customRoles.workspaceId, actor.workspaceId),
        sql`lower(${customRoles.name}) = ${n}`,
        exceptId ? ne(customRoles.id, exceptId) : undefined,
      ),
    );
  if (dup) throw new ActionError("There is already a role with that name.");
}

export async function createCustomRole(actor: Actor, input: z.infer<typeof customRoleSchema>) {
  assertAdminish(actor);
  await assertNameFree(actor, input.name);
  const [{ n }] = await db.select({ n: count() }).from(customRoles).where(eq(customRoles.workspaceId, actor.workspaceId));
  if (n >= 30) throw new ActionError("You can have up to 30 custom roles.");
  const [r] = await db
    .insert(customRoles)
    .values({ workspaceId: actor.workspaceId, name: input.name, baseRole: input.baseRole, permissions: {} })
    .returning({ id: customRoles.id });
  return r;
}

/** Rename, or move to another base role (members follow: memberships.role always mirrors the base). */
export async function updateCustomRole(actor: Actor, id: string, input: z.infer<typeof customRoleSchema>) {
  assertAdminish(actor);
  await assertNameFree(actor, input.name, id);
  return db.transaction(async (tx) => {
    const [r] = await tx
      .select()
      .from(customRoles)
      .where(and(eq(customRoles.id, id), eq(customRoles.workspaceId, actor.workspaceId)));
    if (!r) throw new ActionError("That role was not found.", "not_found");
    await tx.update(customRoles).set({ name: input.name, baseRole: input.baseRole }).where(eq(customRoles.id, id));
    if (r.baseRole !== input.baseRole)
      await tx
        .update(memberships)
        .set({ role: input.baseRole })
        .where(and(eq(memberships.workspaceId, actor.workspaceId), eq(memberships.customRoleId, id)));
    return { id };
  });
}

/** Delete a custom role. Its members go back to its base role (their memberships.role already is the base). */
export async function deleteCustomRole(actor: Actor, id: string) {
  assertAdminish(actor);
  return db.transaction(async (tx) => {
    const [r] = await tx
      .select()
      .from(customRoles)
      .where(and(eq(customRoles.id, id), eq(customRoles.workspaceId, actor.workspaceId)));
    if (!r) throw new ActionError("That role was not found.", "not_found");
    const moved = await tx
      .update(memberships)
      .set({ customRoleId: null, role: r.baseRole })
      .where(and(eq(memberships.workspaceId, actor.workspaceId), eq(memberships.customRoleId, id)))
      .returning({ id: memberships.userId });
    await tx.delete(customRoles).where(eq(customRoles.id, id));
    return { moved: moved.length, baseRole: r.baseRole };
  });
}

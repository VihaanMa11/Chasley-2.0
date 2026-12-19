import type { Role, WorkspaceSettings } from "./types";

/**
 * Permission catalogue. "bool" permissions are on/off; "scope" permissions say
 * which records the role may act on. Scopes resolve through memberships.reports_to:
 *   all            – every record in the workspace
 *   team_assigned  – my team (everyone reporting to me, directly or not) + tasks I assigned or own
 *   team           – my team + me
 *   assigned       – tasks I assigned or that are assigned to me
 *   none           – nothing
 */
export type PermissionDef =
  | { key: string; area: string; label: string; type: "bool" }
  | { key: string; area: string; label: string; type: "scope"; options: Scope[] };

export type Scope = "all" | "team_assigned" | "team" | "assigned" | "none";
export const SCOPE_LABEL: Record<Scope, string> = {
  all: "All",
  team_assigned: "My team + assigned",
  team: "My team + me",
  assigned: "Assigned",
  none: "None",
};

export const PERMISSIONS: PermissionDef[] = [
  { key: "template.create", area: "Task template", label: "Create", type: "bool" },
  { key: "template.edit", area: "Task template", label: "Edit", type: "bool" },
  { key: "template.view", area: "Task template", label: "View", type: "bool" },
  { key: "template.delete", area: "Task template", label: "Delete", type: "bool" },
  { key: "task.create", area: "Task", label: "Create", type: "bool" },
  { key: "task.edit", area: "Task", label: "Edit", type: "scope", options: ["all", "team_assigned", "assigned", "none"] },
  { key: "task.delete", area: "Task", label: "Delete", type: "scope", options: ["all", "team_assigned", "assigned", "none"] },
  { key: "task.view_all", area: "Task", label: "View others' tasks", type: "scope", options: ["all", "team", "none"] },
  { key: "task.import", area: "Task", label: "Import", type: "bool" },
  { key: "task.export", area: "Task", label: "Export", type: "scope", options: ["all", "team", "none"] },
  { key: "team.add", area: "My team", label: "Add", type: "bool" },
  { key: "team.edit", area: "My team", label: "Edit", type: "scope", options: ["all", "team", "none"] },
  { key: "team.delete", area: "My team", label: "Delete", type: "scope", options: ["all", "none"] },
  { key: "team.view", area: "My team", label: "View", type: "scope", options: ["all", "team"] },
  { key: "links.add", area: "Links", label: "Add", type: "bool" },
  { key: "links.edit", area: "Links", label: "Edit", type: "bool" },
  { key: "links.delete", area: "Links", label: "Delete", type: "bool" },
  { key: "customize.category", area: "Customize", label: "Create category / tag", type: "bool" },
  { key: "customize.group", area: "Customize", label: "Create group", type: "bool" },
  { key: "customize.group_task", area: "Customize", label: "Create group task", type: "bool" },
  { key: "customize.subtask", area: "Customize", label: "Create sub task", type: "bool" },
  { key: "customize.bulk_delete", area: "Customize", label: "Bulk delete tasks", type: "bool" },
  { key: "customize.integrations", area: "Customize", label: "Webhooks / API keys / WhatsApp", type: "bool" },
  { key: "customize.settings", area: "Customize", label: "Workspace settings", type: "bool" },
  { key: "notices.post", area: "Notices", label: "Post notices", type: "bool" },
];

const allBool = (v: boolean) =>
  Object.fromEntries(PERMISSIONS.filter((p) => p.type === "bool").map((p) => [p.key, v])) as Record<string, boolean>;

export const DEFAULT_PERMISSIONS: Record<Role, Record<string, string | boolean>> = {
  admin: {
    ...allBool(true),
    "task.edit": "all",
    "task.delete": "all",
    "task.view_all": "all",
    "task.export": "all",
    "team.edit": "all",
    "team.delete": "all",
    "team.view": "all",
  },
  manager: {
    ...allBool(true),
    "team.add": false,
    "customize.bulk_delete": false,
    "customize.subtask": false,
    "customize.integrations": false,
    "customize.settings": false,
    "task.edit": "team_assigned",
    "task.delete": "assigned",
    "task.view_all": "team",
    "task.export": "team",
    "team.edit": "none",
    "team.delete": "none",
    "team.view": "all",
  },
  member: {
    ...allBool(true),
    "task.import": false,
    "team.add": false,
    "customize.bulk_delete": false,
    "customize.subtask": false,
    "customize.integrations": false,
    "customize.settings": false,
    "notices.post": false,
    "task.edit": "assigned",
    "task.delete": "assigned",
    "task.view_all": "none",
    "task.export": "none",
    "team.edit": "none",
    "team.delete": "none",
    "team.view": "all",
  },
};

/** Effective permissions for a role: defaults overlaid with the workspace's saved matrix. */
export function resolvePermissions(
  role: Role,
  settings: Pick<WorkspaceSettings, "permissions">,
  customRolePermissions?: Record<string, string | boolean> | null,
): Record<string, string | boolean> {
  const base = { ...DEFAULT_PERMISSIONS[role], ...(settings.permissions?.[role] ?? {}) };
  const merged = customRolePermissions ? { ...base, ...customRolePermissions } : base;
  // admins can never lock themselves out of settings
  if (role === "admin") merged["customize.settings"] = true;
  return merged;
}

export type PermCtx = {
  userId: string;
  role: Role;
  perms: Record<string, string | boolean>;
  /** user ids reporting to me, directly or indirectly (not including me) */
  teamIds: string[];
};

export function can(ctx: PermCtx, key: string): boolean {
  return ctx.perms[key] === true;
}

export function scopeOf(ctx: PermCtx, key: string): Scope {
  const v = ctx.perms[key];
  return typeof v === "string" ? (v as Scope) : v === true ? "all" : "none";
}

type TaskPeople = { assignerId: string; assigneeId: string };

export function taskInScope(ctx: PermCtx, scope: Scope, task: TaskPeople): boolean {
  const mine = task.assignerId === ctx.userId || task.assigneeId === ctx.userId;
  switch (scope) {
    case "all":
      return true;
    case "team_assigned":
    case "team":
      return mine || ctx.teamIds.includes(task.assigneeId);
    case "assigned":
      return mine;
    default:
      return false;
  }
}

export const canEditTask = (ctx: PermCtx, t: TaskPeople) => taskInScope(ctx, scopeOf(ctx, "task.edit"), t);
export const canDeleteTask = (ctx: PermCtx, t: TaskPeople) => taskInScope(ctx, scopeOf(ctx, "task.delete"), t);

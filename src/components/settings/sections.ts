/** The settings sub-pages and who may open each. Shared by the server layout and the client nav. */
export type SettingsSection =
  | "general"
  | "categories"
  | "tags"
  | "holidays"
  | "notifications"
  | "roles"
  | "integrations"
  | "import-export";

type Perms = Record<string, string | boolean>;

const isOn = (p: Perms, k: string) => p[k] === true;

export const SECTION_ACCESS: Record<SettingsSection, (p: Perms) => boolean> = {
  general: (p) => isOn(p, "customize.settings"),
  categories: (p) => isOn(p, "customize.category"),
  tags: (p) => isOn(p, "customize.category"),
  holidays: (p) => isOn(p, "customize.settings"),
  notifications: (p) => isOn(p, "customize.settings"),
  roles: (p) => isOn(p, "customize.settings"),
  integrations: (p) => isOn(p, "customize.integrations"),
  "import-export": (p) => isOn(p, "task.import") || (typeof p["task.export"] === "string" && p["task.export"] !== "none"),
};

export function visibleSections(p: Perms): SettingsSection[] {
  return (Object.keys(SECTION_ACCESS) as SettingsSection[]).filter((s) => SECTION_ACCESS[s](p));
}

export const SECTION_HREF: Record<SettingsSection, string> = {
  general: "/settings",
  categories: "/settings/categories",
  tags: "/settings/tags",
  holidays: "/tasks/holidays",
  notifications: "/settings/notifications",
  roles: "/settings/roles",
  integrations: "/settings/integrations",
  "import-export": "/settings/import-export",
};

import {
  Activity,
  CalendarOff,
  Eye,
  FileStack,
  LayoutDashboard,
  Layers,
  Lightbulb,
  Link2,
  ListTodo,
  type LucideIcon,
  Megaphone,
  Send,
  Settings,
  Trash2,
  UserCog,
  Users2,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon; perm?: (p: Record<string, string | boolean>) => boolean };
export type NavSection = { label?: string; items: NavItem[] };

export const NAV: NavSection[] = [
  { items: [{ href: "/dashboard", label: "Dashboard", icon: LayoutDashboard }] },
  {
    label: "Tasks",
    items: [
      { href: "/tasks/my", label: "My Tasks", icon: ListTodo },
      { href: "/tasks/delegated", label: "Delegated", icon: Send },
      { href: "/tasks/subscribed", label: "In Loop", icon: Eye },
      { href: "/tasks/all", label: "All Tasks", icon: Layers, perm: (p) => p["task.view_all"] !== "none" },
      { href: "/tasks/templates", label: "Templates", icon: FileStack, perm: (p) => p["template.view"] === true },
      { href: "/tasks/activities", label: "Activities", icon: Activity },
      { href: "/tasks/holidays", label: "Holidays", icon: CalendarOff },
      { href: "/tasks/deleted", label: "Deleted", icon: Trash2 },
    ],
  },
  {
    label: "Workspace",
    items: [
      { href: "/groups", label: "Groups", icon: Users2 },
      { href: "/links", label: "Links", icon: Link2 },
      { href: "/ideas", label: "Idea Board", icon: Lightbulb },
      { href: "/notices", label: "Notices", icon: Megaphone },
    ],
  },
  {
    label: "Admin",
    items: [
      { href: "/team", label: "My Team", icon: UserCog },
      {
        href: "/settings",
        label: "Settings",
        icon: Settings,
        // shown to anyone who can open at least one settings page
        perm: (p) =>
          p["customize.settings"] === true ||
          p["customize.category"] === true ||
          p["customize.integrations"] === true ||
          p["task.import"] === true ||
          (p["task.export"] ?? "none") !== "none",
      },
    ],
  },
];

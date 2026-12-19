"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import {
  ArrowLeftRight,
  Bell,
  CalendarOff,
  type LucideIcon,
  Palette,
  Plug,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { SettingsSection } from "./sections";

const ITEMS: { key: SettingsSection; href: string; label: string; icon: LucideIcon }[] = [
  { key: "general", href: "/settings", label: "General", icon: SlidersHorizontal },
  { key: "categories", href: "/settings/categories", label: "Categories", icon: Palette },
  { key: "tags", href: "/settings/tags", label: "Tags", icon: Tag },
  { key: "holidays", href: "/tasks/holidays", label: "Holidays", icon: CalendarOff },
  { key: "notifications", href: "/settings/notifications", label: "Notifications", icon: Bell },
  { key: "roles", href: "/settings/roles", label: "Roles & permissions", icon: ShieldCheck },
  { key: "integrations", href: "/settings/integrations", label: "Integrations", icon: Plug },
  { key: "import-export", href: "/settings/import-export", label: "Import & export", icon: ArrowLeftRight },
];

export function SettingsNav({ visible }: { visible: SettingsSection[] }) {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return;
    const n = nav.getBoundingClientRect();
    const a = active.getBoundingClientRect();
    nav.scrollTo({ left: nav.scrollLeft + a.left - n.left - (n.width - a.width) / 2, behavior: "smooth" });
  }, [pathname]);
  const items = ITEMS.filter((i) => visible.includes(i.key));
  return (
    <nav ref={navRef} aria-label="Settings" className="-mx-3 overflow-x-auto px-3 lg:mx-0 lg:w-52 lg:shrink-0 lg:overflow-visible lg:px-0">
      <ul className="flex gap-1 border-b lg:sticky lg:top-20 lg:flex-col lg:gap-0.5 lg:border-b-0">
        {items.map(({ href, label, icon: Icon }) => {
          const active = href === "/settings" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={href} className="shrink-0">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "-mb-px flex items-center gap-2 border-b-2 px-3 py-2 text-sm whitespace-nowrap transition-colors lg:mb-0 lg:rounded-md lg:border-b-0 lg:px-2.5 lg:py-1.5",
                  active
                    ? "border-primary font-medium text-foreground lg:bg-accent lg:text-accent-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground lg:hover:bg-muted",
                )}
              >
                <Icon className={cn("size-4", active && "text-primary")} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

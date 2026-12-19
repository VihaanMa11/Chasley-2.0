"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { LogOut, Menu, Moon, Plus, Search, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { logout } from "@/app/(auth)/actions";
import { BrandMark } from "@/components/brand-mark";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserAvatar } from "@/components/user-avatar";
import { useWorkspace } from "@/components/workspace-context";
import { ROLE_LABEL } from "@/lib/types";
import { cn } from "@/lib/utils";
import { CommandSearch, useCommandSearch } from "./command-search";
import { NotificationsBell } from "./notifications-bell";
import { NAV } from "./nav";
import { useTaskDialog } from "@/components/tasks/task-dialog-context";

function SidebarNav({ onNavigate, badges = {} }: { onNavigate?: () => void; badges?: Record<string, number> }) {
  const pathname = usePathname();
  const { perms, appName, workspace } = useWorkspace();
  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-14 items-center gap-2.5 px-4">
        <BrandMark className="size-7" />
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-white">{appName}</div>
          <div className="truncate text-[0.7rem] text-sidebar-foreground/60">{workspace.name}</div>
        </div>
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 pt-2 pb-6" aria-label="Main">
        {NAV.map((section, i) => {
          const items = section.items.filter((it) => !it.perm || it.perm(perms));
          if (!items.length) return null;
          return (
            <div key={i}>
              {section.label && (
                <div className="px-2.5 pb-1.5 text-[0.68rem] font-medium tracking-wider text-sidebar-foreground/45 uppercase">
                  {section.label}
                </div>
              )}
              <ul className="space-y-0.5">
                {items.map(({ href, label, icon: Icon }) => {
                  const active = pathname === href || pathname.startsWith(href + "/");
                  return (
                    <li key={href}>
                      <Link
                        href={href}
                        onClick={onNavigate}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors",
                          active
                            ? "bg-sidebar-accent font-medium text-white"
                            : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-white",
                        )}
                      >
                        <Icon className={cn("size-4", active && "text-sidebar-primary")} />
                        {label}
                        {(badges[href] ?? 0) > 0 && (
                          <span className="ml-auto rounded-full bg-sidebar-primary px-1.5 text-[0.65rem] font-semibold text-sidebar-primary-foreground">
                            {badges[href]}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>
    </div>
  );
}

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Toggle dark mode"
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
        >
          <Sun className="hidden dark:block" />
          <Moon className="dark:hidden" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>Light / dark</TooltipContent>
    </Tooltip>
  );
}

function UserMenu() {
  const { me } = useWorkspace();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex items-center gap-2 rounded-md py-1 pr-2 pl-1 text-left hover:bg-muted" aria-label="Account">
          <UserAvatar name={me.name} src={me.avatarUrl} className="size-7" />
          <span className="hidden leading-tight sm:block">
            <span className="block text-sm font-medium">{me.name}</span>
            <span className="block text-[0.7rem] text-muted-foreground">{ROLE_LABEL[me.role]}</span>
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="font-normal">
          <div className="text-sm font-medium">{me.name}</div>
          <div className="truncate text-xs text-muted-foreground">{me.email}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/profile">Profile & password</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/notifications">All notifications</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => logout()}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShell({
  children,
  unread,
  badges,
}: {
  children: React.ReactNode;
  unread: number;
  badges?: Record<string, number>;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const search = useCommandSearch();
  const { openCreate } = useTaskDialog();
  const { perms } = useWorkspace();
  return (
    <div className="min-h-svh lg:pl-60">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 lg:block">
        <SidebarNav badges={badges} />
      </aside>
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-64 border-none p-0" showCloseButton={false}>
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SidebarNav badges={badges} onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>

      <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur sm:px-5">
        <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu" onClick={() => setMobileOpen(true)}>
          <Menu />
        </Button>
        <button
          onClick={() => search.setOpen(true)}
          className="flex h-9 w-full max-w-md items-center gap-2 rounded-md border bg-muted/40 px-3 text-sm text-muted-foreground hover:bg-muted"
        >
          <Search className="size-4" />
          <span className="flex-1 text-left">Search tasks or jump to…</span>
          <kbd className="hidden rounded border bg-background px-1.5 font-mono text-[0.65rem] sm:inline">Ctrl K</kbd>
        </button>
        <div className="ml-auto flex items-center gap-1">
          <NotificationsBell initialUnread={unread} />
          <ThemeToggle />
          <UserMenu />
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1600px] p-3 pb-24 sm:p-5 sm:pb-24">{children}</main>

      {perms["task.create"] === true && (
        <Button
          size="icon-lg"
          className="fixed right-5 bottom-5 z-30 size-12 rounded-full shadow-lg"
          aria-label="Create task"
          onClick={() => openCreate()}
        >
          <Plus className="size-6" />
        </Button>
      )}
      <CommandSearch state={search} />
    </div>
  );
}

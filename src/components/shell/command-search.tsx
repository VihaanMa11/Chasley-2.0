"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useWorkspace } from "@/components/workspace-context";
import { searchTasks } from "@/app/(app)/shell-actions";
import { NAV } from "./nav";

export function useCommandSearch() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return { open, setOpen };
}

type Hit = { seqNo: number; title: string; status: string };

export function CommandSearch({ state }: { state: ReturnType<typeof useCommandSearch> }) {
  const router = useRouter();
  const pathname = usePathname();
  const { perms } = useWorkspace();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [, start] = useTransition();

  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => start(async () => setHits(await searchTasks(q))), 200);
    return () => clearTimeout(t);
  }, [q]);

  const go = (href: string) => {
    state.setOpen(false);
    setQ("");
    router.push(href);
  };
  const pages = NAV.flatMap((s) => s.items).filter((i) => !i.perm || i.perm(perms));

  return (
    <CommandDialog open={state.open} onOpenChange={state.setOpen} title="Search" description="Search tasks or pages">
      <Command>
      <CommandInput placeholder="Task title or number (T-123), or a page…" value={q} onValueChange={setQ} />
      <CommandList>
        <CommandEmpty>Nothing found.</CommandEmpty>
        {q.trim().length >= 2 && hits.length > 0 && (
          <CommandGroup heading="Tasks">
            {hits.map((h) => (
              <CommandItem key={h.seqNo} value={`T-${h.seqNo} ${h.title}`} onSelect={() => go(`${pathname}?task=${h.seqNo}`)}>
                <span className="font-mono text-xs text-muted-foreground">T-{h.seqNo}</span>
                <span className="truncate">{h.title}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        <CommandGroup heading="Go to">
          {pages.map(({ href, label, icon: Icon }) => (
            <CommandItem key={href} value={label} onSelect={() => go(href)}>
              <Icon /> {label}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
      </Command>
    </CommandDialog>
  );
}

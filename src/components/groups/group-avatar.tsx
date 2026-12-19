"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { initials } from "@/components/user-avatar";
import { cn } from "@/lib/utils";

const PALETTE = ["#0f766e", "#2563eb", "#7c3aed", "#c2410c", "#be185d", "#4d7c0f", "#0369a1", "#a16207"];

function colorFor(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

/** A group's picture, or its initials on a colour picked from its id. Rounded square, unlike people. */
export function GroupAvatar({ name, id, src, className }: { name: string; id: string; src?: string | null; className?: string }) {
  return (
    <Avatar className={cn("size-9 rounded-lg after:rounded-lg", className)}>
      {src ? <AvatarImage src={src} alt="" className="rounded-lg" /> : null}
      <AvatarFallback className="rounded-lg text-xs font-semibold text-white" style={{ backgroundColor: colorFor(id) }}>
        {initials(name)}
      </AvatarFallback>
    </Avatar>
  );
}

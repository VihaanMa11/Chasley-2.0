import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

const PALETTE = ["#0f766e", "#2563eb", "#7c3aed", "#c2410c", "#be185d", "#4d7c0f", "#0369a1", "#a16207"];

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

function colorFor(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function UserAvatar({
  name,
  src,
  className,
  title,
}: {
  name: string;
  src?: string | null;
  className?: string;
  title?: string;
}) {
  return (
    <Avatar className={cn("size-7", className)} title={title ?? name}>
      {src ? <AvatarImage src={src} alt="" /> : null}
      <AvatarFallback className="text-[0.65rem] font-semibold text-white" style={{ backgroundColor: colorFor(name) }}>
        {initials(name)}
      </AvatarFallback>
    </Avatar>
  );
}

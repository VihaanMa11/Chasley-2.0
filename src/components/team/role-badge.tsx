import { ROLE_LABEL, type Role } from "@/lib/types";
import { cn } from "@/lib/utils";

const STYLE: Record<Role | "custom", string> = {
  admin: "bg-primary/10 text-primary ring-primary/25",
  manager: "bg-chart-3/10 text-chart-3 ring-chart-3/25",
  member: "bg-muted text-muted-foreground ring-border",
  custom: "bg-chart-2/12 text-[color-mix(in_oklch,var(--chart-2),black_35%)] ring-chart-2/35 dark:text-chart-2",
};

export function RoleBadge({ role, customName, className }: { role: Role; customName?: string | null; className?: string }) {
  return (
    <span
      title={customName ? `Custom role, based on ${ROLE_LABEL[role]}` : undefined}
      className={cn(
        "inline-flex max-w-40 items-center truncate rounded-full px-2 py-0.5 text-[0.7rem] font-medium ring-1 ring-inset",
        STYLE[customName ? "custom" : role],
        className,
      )}
    >
      {customName ?? ROLE_LABEL[role]}
    </span>
  );
}

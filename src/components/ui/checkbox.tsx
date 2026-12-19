"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * A native checkbox with the same API as the shadcn/Radix one (checked, onCheckedChange).
 * Native inputs render identically on server and client, which avoids hydration warnings
 * from Radix's hidden form input, and they work with labels and keyboards out of the box.
 */
type Props = Omit<React.ComponentProps<"input">, "type" | "checked" | "onChange" | "defaultChecked"> & {
  checked?: boolean | "indeterminate";
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
};

function Checkbox({ className, checked, onCheckedChange, ...props }: Props) {
  const ref = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (ref.current) ref.current.indeterminate = checked === "indeterminate";
  }, [checked]);
  return (
    <input
      ref={ref}
      type="checkbox"
      data-slot="checkbox"
      checked={checked === undefined ? undefined : checked === true}
      onChange={(e) => onCheckedChange?.(e.target.checked)}
      className={cn(
        "size-4 shrink-0 cursor-pointer rounded-[4px] border border-input accent-[var(--brand)] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export { Checkbox };

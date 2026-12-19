"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * A toggle switch (role="switch") with the shadcn API (checked, onCheckedChange).
 * Rendered as a plain button so server and client markup match.
 */
type Props = Omit<React.ComponentProps<"button">, "onChange" | "value"> & {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  name?: string;
  size?: "sm" | "default";
};

function Switch({ className, checked, defaultChecked, onCheckedChange, name, size = "default", disabled, ...props }: Props) {
  const [inner, setInner] = React.useState(!!defaultChecked);
  const on = checked ?? inner;
  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        data-slot="switch"
        data-state={on ? "checked" : "unchecked"}
        disabled={disabled}
        onClick={() => {
          if (checked === undefined) setInner(!on);
          onCheckedChange?.(!on);
        }}
        className={cn(
          "inline-flex shrink-0 cursor-pointer items-center rounded-full border border-transparent p-0.5 transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
          size === "sm" ? "h-4 w-7" : "h-5 w-9",
          on ? "bg-primary" : "bg-input dark:bg-input/80",
          className,
        )}
        {...props}
      >
        <span
          className={cn(
            "pointer-events-none block rounded-full bg-background shadow-sm transition-transform",
            size === "sm" ? "size-3" : "size-4",
            on ? (size === "sm" ? "translate-x-3" : "translate-x-4") : "translate-x-0",
          )}
        />
      </button>
      {name && <input type="hidden" name={name} value={on ? "on" : ""} />}
    </>
  );
}

export { Switch };

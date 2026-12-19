"use client";

import { Search } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * A search input bound to a URL value: typing commits after a short pause, and the box follows
 * the URL when it changes from elsewhere (e.g. "Clear filters").
 */
export function SearchBox({
  value,
  onCommit,
  placeholder,
  label,
  className,
  delay = 300,
}: {
  value: string;
  onCommit: (text: string) => void;
  placeholder: string;
  label: string;
  className?: string;
  delay?: number;
}) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  const [sent, setSent] = useState(value);
  if (value !== seen) {
    setSeen(value);
    // ignore the echo of what we just sent, so a fast typist doesn't lose characters
    if (value !== sent) setText(value);
  }
  const commit = useEffectEvent((t: string) => {
    setSent(t);
    onCommit(t);
  });
  useEffect(() => {
    if (text === value) return;
    const t = setTimeout(() => commit(text), delay);
    return () => clearTimeout(t);
  }, [text, value, delay]);

  return (
    <div className={cn("relative w-full sm:w-64", className)}>
      <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} className="h-8 pl-8" aria-label={label} />
    </div>
  );
}

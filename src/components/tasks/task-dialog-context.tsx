"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, Suspense, useCallback, useContext, useMemo, useState } from "react";
import { TaskDrawer } from "./task-drawer";
import { TaskFormDialog, type TaskFormMode, type TaskFormValues } from "./task-form-dialog";

type Ctx = {
  openCreate: (initial?: Partial<TaskFormValues>, parentLabel?: string) => void;
  openEdit: (m: Extract<TaskFormMode, { kind: "edit" }>) => void;
  openTask: (seqNo: number) => void;
};

const TaskDialogCtx = createContext<Ctx | null>(null);

export function useTaskDialog() {
  const c = useContext(TaskDialogCtx);
  if (!c) throw new Error("useTaskDialog must be inside <TaskDialogProvider>");
  return c;
}

function DrawerFromUrl() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const ref = params.get("task");
  const close = useCallback(() => {
    const next = new URLSearchParams(params.toString());
    next.delete("task");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [params, pathname, router]);
  return <TaskDrawer taskRef={ref} onClose={close} />;
}

export function TaskDialogProvider({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<TaskFormMode | null>(null);
  const router = useRouter();
  const pathname = usePathname();
  const value = useMemo<Ctx>(
    () => ({
      openCreate: (initial, parentLabel) => setMode({ kind: "create", initial, parentLabel }),
      openEdit: (m) => setMode(m),
      openTask: (seqNo) => {
        const next = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
        next.set("task", String(seqNo));
        router.push(`${pathname}?${next.toString()}`, { scroll: false });
      },
    }),
    [pathname, router],
  );
  return (
    <TaskDialogCtx.Provider value={value}>
      {children}
      <TaskFormDialog mode={mode} onClose={() => setMode(null)} />
      <Suspense>
        <DrawerFromUrl />
      </Suspense>
    </TaskDialogCtx.Provider>
  );
}

import { CheckCheck, Repeat, BellRing, BarChart3 } from "lucide-react";
import { APP_NAME } from "@/lib/brand";
import { BrandMark } from "@/components/brand-mark";

const POINTS = [
  { icon: CheckCheck, text: "Delegate work and see who finished on time" },
  { icon: Repeat, text: "Daily, weekly and monthly checklists that create themselves" },
  { icon: BellRing, text: "Reminders on email, WhatsApp and the browser" },
  { icon: BarChart3, text: "Scores per person, category and team" },
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-svh lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-sidebar p-12 text-sidebar-foreground lg:flex lg:flex-col">
        <div className="flex items-center gap-3">
          <BrandMark className="size-9" />
          <span className="text-lg font-semibold tracking-tight text-white">{APP_NAME}</span>
        </div>
        <div className="mt-auto max-w-md">
          <h1 className="text-4xl leading-tight font-semibold tracking-tight text-white">
            Every task, owner and deadline in one place.
          </h1>
          <ul className="mt-8 space-y-4">
            {POINTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-3 text-sm text-sidebar-foreground/85">
                <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md bg-sidebar-accent text-sidebar-primary">
                  <Icon className="size-4" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -bottom-24 size-96 rounded-full bg-sidebar-primary/10 blur-3xl"
        />
      </aside>
      <main className="flex items-center justify-center p-6 sm:p-12">{children}</main>
    </div>
  );
}

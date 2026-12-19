"use server";

import { count, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { categories, memberships, users, workspaces } from "@/db/schema";
import { hashPassword, passwordProblem, verifyPassword } from "@/lib/auth/password";
import { createSession, destroySession } from "@/lib/auth/session";

export type FormState = { error?: string } | undefined;

// Simple in-memory throttle: 10 failed attempts per email+IP per 15 minutes.
const attempts = new Map<string, { n: number; until: number }>();
function throttled(key: string) {
  const a = attempts.get(key);
  return !!a && a.n >= 10 && a.until > Date.now();
}
function fail(key: string) {
  const a = attempts.get(key);
  const fresh = !a || a.until < Date.now();
  attempts.set(key, { n: fresh ? 1 : a!.n + 1, until: Date.now() + 15 * 60e3 });
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const ip = ((await headers()).get("x-forwarded-for") ?? "").split(",")[0].trim();
  const key = `${email}|${ip}`;
  if (throttled(key)) return { error: "Too many attempts. Try again in 15 minutes." };
  const [u] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  const ok = await verifyPassword(password, u?.passwordHash);
  if (!u || !ok) {
    fail(key);
    return { error: "That email and password don't match." };
  }
  const [m] = await db.select().from(memberships).where(eq(memberships.userId, u.id)).limit(1);
  if (!m || m.deletedAt || m.status !== "active") return { error: "Your account is not active. Ask your admin." };
  attempts.delete(key);
  await createSession(u.id);
  const next = String(form.get("next") ?? "");
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}

export async function needsSetup(): Promise<boolean> {
  const [{ n }] = await db.select({ n: count() }).from(users);
  return n === 0;
}

const setupSchema = z.object({
  company: z.string().trim().min(2, "Enter your company name").max(120),
  industry: z.string().trim().max(80).optional(),
  timezone: z.string().trim().min(3),
  firstName: z.string().trim().min(1, "Enter your first name").max(60),
  lastName: z.string().trim().max(60).optional().default(""),
  email: z.email("Enter a valid email").transform((s) => s.toLowerCase()),
  password: z.string(),
});

const STARTER_CATEGORIES: [string, string][] = [
  ["General", "#64748b"],
  ["Operations", "#0f766e"],
  ["Sales", "#2563eb"],
  ["Accounts", "#a16207"],
  ["Admin", "#7c3aed"],
];

export async function setup(_: FormState, form: FormData): Promise<FormState> {
  if (!(await needsSetup())) return { error: "This workspace is already set up. Sign in instead." };
  const parsed = setupSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form." };
  const d = parsed.data;
  const pwErr = passwordProblem(d.password);
  if (pwErr) return { error: pwErr };
  try {
    Intl.DateTimeFormat(undefined, { timeZone: d.timezone });
  } catch {
    return { error: "Unknown time zone." };
  }
  const passwordHash = await hashPassword(d.password);
  const userId = await db.transaction(async (tx) => {
    const [ws] = await tx
      .insert(workspaces)
      .values({ name: d.company, industry: d.industry || null, timezone: d.timezone })
      .returning();
    const [u] = await tx
      .insert(users)
      .values({ email: d.email, passwordHash, firstName: d.firstName, lastName: d.lastName ?? "" })
      .returning();
    await tx.insert(memberships).values({ workspaceId: ws.id, userId: u.id, role: "admin" });
    await tx
      .insert(categories)
      .values(STARTER_CATEGORIES.map(([name, color], i) => ({ workspaceId: ws.id, name, color, sortOrder: i })));
    return u.id;
  });
  await createSession(userId);
  redirect("/dashboard");
}

import { createHash } from "node:crypto";
import type { Metadata } from "next";
import { and, desc, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/db";
import { customRoles, sessions, users } from "@/db/schema";
import { ProfileView } from "@/components/team/profile-view";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { requireCurrent } from "@/lib/current";

export const metadata: Metadata = { title: "My profile" };

export default async function ProfilePage() {
  const cur = await requireCurrent();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const mine = token ? createHash("sha256").update(token).digest("hex") : null;

  const [[u], devices, [custom]] = await Promise.all([
    db
      .select({
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        countryCode: users.countryCode,
        phone: users.phone,
        avatarUrl: users.avatarUrl,
      })
      .from(users)
      .where(eq(users.id, cur.userId)),
    db
      .select({ id: sessions.id, createdAt: sessions.createdAt, userAgent: sessions.userAgent, ip: sessions.ip })
      .from(sessions)
      .where(and(eq(sessions.userId, cur.userId), gt(sessions.expiresAt, new Date())))
      .orderBy(desc(sessions.createdAt))
      .limit(50),
    cur.membership.customRoleId
      ? db.select({ name: customRoles.name }).from(customRoles).where(eq(customRoles.id, cur.membership.customRoleId))
      : Promise.resolve([]),
  ]);

  return (
    <ProfileView
      profile={{ ...u, countryCode: u.countryCode || "+91", phone: u.phone ?? "" }}
      role={cur.role}
      customRoleName={custom?.name ?? null}
      timezone={cur.timezone}
      devices={devices.map((d, i) => ({
        // session ids stay on the server
        key: String(i),
        current: d.id === mine,
        createdAt: d.createdAt.toISOString(),
        userAgent: d.userAgent,
        ip: d.ip,
      }))}
    />
  );
}

import { and, asc, count, eq, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { categories, groupMembers, groups, memberships, notifications, tags, users } from "@/db/schema";
import { AppShell } from "@/components/shell/app-shell";
import { TaskDialogProvider } from "@/components/tasks/task-dialog-context";
import { WorkspaceProvider, type WorkspaceData } from "@/components/workspace-context";
import { APP_NAME } from "@/lib/brand";
import { requireCurrent } from "@/lib/current";
import { whatsappReady } from "@/server/channels/whatsapp";
import { unreadNoticeCount } from "@/server/notices";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const cur = await requireCurrent();
  const ws = cur.workspaceId;

  const [members, cats, tagRows, groupRows, [{ unread }], unreadNotices] = await Promise.all([
    db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        avatarUrl: users.avatarUrl,
        role: memberships.role,
        reportsTo: memberships.reportsTo,
        taskAccess: memberships.taskAccess,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.workspaceId, ws), isNull(memberships.deletedAt), eq(memberships.status, "active")))
      .orderBy(asc(users.firstName), asc(users.lastName)),
    db
      .select({ id: categories.id, name: categories.name, color: categories.color })
      .from(categories)
      .where(and(eq(categories.workspaceId, ws), isNull(categories.deletedAt)))
      .orderBy(asc(categories.sortOrder), asc(categories.name)),
    db
      .select({ id: tags.id, name: tags.name, color: tags.color })
      .from(tags)
      .where(and(eq(tags.workspaceId, ws), isNull(tags.deletedAt)))
      .orderBy(asc(tags.name)),
    db
      .selectDistinct({ id: groups.id, name: groups.name })
      .from(groups)
      .leftJoin(groupMembers, and(eq(groupMembers.groupId, groups.id), eq(groupMembers.userId, cur.userId)))
      .where(
        and(
          eq(groups.workspaceId, ws),
          isNull(groups.deletedAt),
          cur.role === "admin" ? sql`true` : or(eq(groups.isPublic, true), eq(groupMembers.userId, cur.userId)),
        ),
      )
      .orderBy(asc(groups.name)),
    db
      .select({ unread: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, cur.userId), isNull(notifications.readAt))),
    unreadNoticeCount(cur),
  ]);

  const data: WorkspaceData = {
    appName: APP_NAME,
    me: {
      id: cur.userId,
      name: `${cur.user.firstName} ${cur.user.lastName}`.trim(),
      email: cur.user.email,
      role: cur.role,
      avatarUrl: cur.user.avatarUrl,
    },
    workspace: { id: ws, name: cur.workspace.name, timezone: cur.timezone },
    members: members.map((m) => ({
      id: m.id,
      name: `${m.firstName} ${m.lastName}`.trim(),
      email: m.email,
      avatarUrl: m.avatarUrl,
      role: m.role,
      reportsTo: m.reportsTo,
      taskAccess: m.taskAccess,
    })),
    categories: cats,
    tags: tagRows,
    groups: groupRows,
    perms: cur.perms,
    settings: {
      remarksRequired: cur.settings.remarksRequired,
      attachmentRequired: cur.settings.attachmentRequired,
      imageRequired: cur.settings.imageRequired,
      defaultReminders: cur.settings.defaultReminders,
      whatsappEnabled: whatsappReady(cur.settings),
    },
  };

  return (
    <WorkspaceProvider value={data}>
      <TaskDialogProvider>
        <AppShell unread={unread} badges={{ "/notices": unreadNotices }}>{children}</AppShell>
      </TaskDialogProvider>
    </WorkspaceProvider>
  );
}

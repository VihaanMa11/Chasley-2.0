import type { Role } from "@/lib/types";
import type { MemberRow } from "@/server/team";

/** A team-page row, as sent to the client. */
export type TeamMember = Omit<MemberRow, "lastLoginAt"> & {
  lastLoginAt: string | null;
  canEdit: boolean;
  canDelete: boolean;
  isMe: boolean;
};

export type CustomRoleOption = { id: string; name: string; baseRole: Role };

/** Everyone below `rootId` in the reporting tree (not including rootId). */
export function descendantsOf(members: { id: string; reportsTo: string | null }[], rootId: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const m of members) if (m.reportsTo) children.set(m.reportsTo, [...(children.get(m.reportsTo) ?? []), m.id]);
  const out = new Set<string>();
  const stack = [...(children.get(rootId) ?? [])];
  while (stack.length) {
    const id = stack.pop()!;
    if (out.has(id) || id === rootId) continue;
    out.add(id);
    stack.push(...(children.get(id) ?? []));
  }
  return out;
}

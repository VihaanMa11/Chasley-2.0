import type { PermCtx } from "@/lib/permissions";
import type { WorkspaceSettings } from "@/lib/types";

/** Who is acting, with everything the services need to check permissions. Plain data, usable from the worker. */
export type Actor = PermCtx & {
  workspaceId: string;
  settings: WorkspaceSettings;
  timezone: string;
};

export class ActionError extends Error {
  constructor(
    message: string,
    public code: "forbidden" | "invalid" | "not_found" = "invalid",
  ) {
    super(message);
  }
}

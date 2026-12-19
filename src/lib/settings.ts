import { DEFAULT_PERMISSIONS } from "./permissions";
import {
  FREQUENCIES,
  NOTIFY_EVENTS,
  ROLES,
  type Channel,
  type Frequency,
  type NotifyEvent,
  type Role,
  type WorkspaceSettings,
} from "./types";

const everyFrequency = () =>
  Object.fromEntries(NOTIFY_EVENTS.map((e) => [e, [...FREQUENCIES]])) as Record<NotifyEvent, Frequency[]>;

export const DEFAULT_SETTINGS: WorkspaceSettings = {
  remarksRequired: false,
  attachmentRequired: false,
  imageRequired: false,
  notifyEmail: true,
  notifyWhatsapp: false,
  notifyPush: true,
  morningReminderEnabled: true,
  morningReminderTime: "10:30",
  dailyReportEnabled: false,
  dailyReportTime: "19:00",
  defaultReminders: [],
  channelMatrix: Object.fromEntries(
    NOTIFY_EVENTS.map((e) => [e, ["email", "push"] as Channel[]]),
  ) as Record<NotifyEvent, Channel[]>,
  frequencyMatrix: Object.fromEntries(ROLES.map((r) => [r, everyFrequency()])) as Record<
    Role,
    Record<NotifyEvent, Frequency[]>
  >,
  permissions: DEFAULT_PERMISSIONS,
  whatsapp: null,
};

/** Stored settings are partial: fill in anything missing from the defaults. */
export function resolveSettings(stored: Partial<WorkspaceSettings> | null | undefined): WorkspaceSettings {
  const s = stored ?? {};
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    channelMatrix: { ...DEFAULT_SETTINGS.channelMatrix, ...(s.channelMatrix ?? {}) },
    frequencyMatrix: Object.fromEntries(
      ROLES.map((r) => [r, { ...DEFAULT_SETTINGS.frequencyMatrix[r], ...(s.frequencyMatrix?.[r] ?? {}) }]),
    ) as WorkspaceSettings["frequencyMatrix"],
    permissions: Object.fromEntries(
      ROLES.map((r) => [r, { ...DEFAULT_PERMISSIONS[r], ...(s.permissions?.[r] ?? {}) }]),
    ) as WorkspaceSettings["permissions"],
  };
}

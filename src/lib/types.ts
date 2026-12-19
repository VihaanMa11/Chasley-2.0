export const ROLES = ["admin", "manager", "member"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<Role, string> = { admin: "Admin", manager: "Manager", member: "Team Member" };

export const STATUSES = ["pending", "in_progress", "completed"] as const;
export type TaskStatus = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<TaskStatus | "overdue", string> = {
  overdue: "Overdue",
  pending: "Pending",
  in_progress: "In Progress",
  completed: "Completed",
};

export const PRIORITIES = ["high", "medium", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABEL: Record<Priority, string> = { high: "High", medium: "Medium", low: "Low" };

export const FREQUENCIES = ["once", "daily", "weekly", "monthly", "yearly", "periodic", "custom"] as const;
export type Frequency = (typeof FREQUENCIES)[number];
export const FREQUENCY_LABEL: Record<Frequency, string> = {
  once: "One time",
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
  yearly: "Yearly",
  periodic: "Periodically",
  custom: "Custom",
};

export const CHANNELS = ["push", "whatsapp", "email"] as const;
export type Channel = (typeof CHANNELS)[number];
export const CHANNEL_LABEL: Record<Channel, string> = { push: "Mobile / browser", whatsapp: "WhatsApp", email: "Email" };

/** ISO weekday numbers: 1 = Monday … 7 = Sunday. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export const WEEKDAY_SHORT = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export type RepeatRule =
  | { kind: "daily"; skipOffDays?: boolean }
  | { kind: "weekly"; weekdays: number[]; skipOffDays?: boolean }
  | { kind: "monthly"; monthDates: number[]; skipOffDays?: boolean }
  | { kind: "yearly"; month: number; day: number; skipOffDays?: boolean }
  | { kind: "periodic"; intervalDays: number; skipOffDays?: boolean }
  | {
      kind: "custom";
      every: "week" | "month";
      /** every N weeks (every = week) */
      interval?: number;
      /** nth week of the month, 1–4, 5 = last (every = month) */
      nthWeeks?: number[];
      weekdays: number[];
      skipOffDays?: boolean;
    };

export type ReminderInput = {
  channel: Channel;
  amount: number;
  unit: "minutes" | "hours" | "days";
  direction: "before" | "after";
};

export type AttachmentInput = {
  kind: "file" | "image" | "link" | "voice";
  name: string;
  url?: string | null;
  storageKey?: string | null;
  mime?: string | null;
  size?: number | null;
};

/** Everything needed to create one occurrence of a repeating task. */
export type SeriesTemplate = {
  title: string;
  description: string | null;
  priority: Priority;
  categoryId: string | null;
  assignerId: string;
  assigneeId: string;
  watcherIds: string[];
  tagIds: string[];
  checklist: string[];
  reminders: ReminderInput[];
  groupId: string | null;
  parentTaskId: string | null;
  attachments: AttachmentInput[];
};

export const NOTIFY_EVENTS = [
  "task_created",
  "task_edited",
  "task_comment",
  "task_in_progress",
  "task_completed",
  "task_reopened",
  "daily_pending",
] as const;
export type NotifyEvent = (typeof NOTIFY_EVENTS)[number];
export const NOTIFY_EVENT_LABEL: Record<NotifyEvent, string> = {
  task_created: "New task",
  task_edited: "Task edited",
  task_comment: "Task comment",
  task_in_progress: "Task in progress",
  task_completed: "Task completed",
  task_reopened: "Task re-opened",
  daily_pending: "Daily pending-task reminder",
};

export type WorkspaceSettings = {
  remarksRequired: boolean;
  attachmentRequired: boolean;
  imageRequired: boolean;
  notifyEmail: boolean;
  notifyWhatsapp: boolean;
  notifyPush: boolean;
  morningReminderEnabled: boolean;
  morningReminderTime: string; // HH:MM, workspace time zone
  dailyReportEnabled: boolean;
  dailyReportTime: string;
  defaultReminders: ReminderInput[];
  /** which channels each event goes out on (in-app inbox is always on) */
  channelMatrix: Record<NotifyEvent, Channel[]>;
  /** per role: which task frequencies an event notifies for (lets you mute e.g. daily-task edits) */
  frequencyMatrix: Record<Role, Record<NotifyEvent, Frequency[]>>;
  permissions: Record<Role, Record<string, string | boolean>>;
  whatsapp: { phoneNumberId: string; templateName: string; templateLang: string } | null;
};

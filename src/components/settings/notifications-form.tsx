"use client";

import { CheckCircle2, CircleAlert, Loader2 } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { saveNotificationsAction } from "@/app/(app)/settings/actions";
import { RemindersEditor } from "@/components/tasks/reminders-editor";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  CHANNEL_LABEL,
  CHANNELS,
  FREQUENCIES,
  FREQUENCY_LABEL,
  NOTIFY_EVENT_LABEL,
  NOTIFY_EVENTS,
  ROLE_LABEL,
  ROLES,
  type Channel,
  type Frequency,
  type NotifyEvent,
  type ReminderInput,
  type Role,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { SectionHeader, SettingsCard } from "./section-header";

type Values = {
  notifyEmail: boolean;
  notifyWhatsapp: boolean;
  notifyPush: boolean;
  morningReminderEnabled: boolean;
  morningReminderTime: string;
  dailyReportEnabled: boolean;
  dailyReportTime: string;
  defaultReminders: ReminderInput[];
  channelMatrix: Record<NotifyEvent, Channel[]>;
  frequencyMatrix: Record<Role, Record<NotifyEvent, Frequency[]>>;
  whatsapp: { phoneNumberId: string; templateName: string; templateLang: string };
};

type Provider = { name: "xpertapi" | "meta"; tokenSet: boolean; xpertApiSet: boolean };

const master = (provider: Provider): { key: "notifyEmail" | "notifyWhatsapp" | "notifyPush"; channel: Channel; hint: string }[] => [
  { key: "notifyEmail", channel: "email", hint: "Sent to each person's sign-in email." },
  {
    key: "notifyWhatsapp",
    channel: "whatsapp",
    hint:
      provider.name === "xpertapi"
        ? "Text messages through XpertApi to the phone number on each person's profile (set up below)."
        : "Template messages from your WhatsApp Business number (set up below).",
  },
  { key: "notifyPush", channel: "push", hint: "Alerts on phones and browsers where people turned them on." },
];

const masterKey: Record<Channel, "notifyEmail" | "notifyWhatsapp" | "notifyPush"> = {
  email: "notifyEmail",
  whatsapp: "notifyWhatsapp",
  push: "notifyPush",
};

const FREQ_SHORT: Record<Frequency, string> = { ...FREQUENCY_LABEL, periodic: "Periodic" };

/** Checkbox inside a matrix cell, with a full label for screen readers. */
function Cell({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange?: (v: boolean) => void; disabled?: boolean }) {
  return (
    <td className="px-1 py-2 text-center sm:px-2">
      <Checkbox aria-label={label} checked={checked} disabled={disabled} onCheckedChange={onChange} className="align-middle" />
    </td>
  );
}

export function NotificationsForm({ initial, timezone, provider }: { initial: Values; timezone: string; provider: Provider }) {
  const [v, setV] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [role, setRole] = useState<Role>("admin");
  const [busy, start] = useTransition();
  const dirty = JSON.stringify(v) !== JSON.stringify(saved);
  const set = <K extends keyof Values>(k: K, val: Values[K]) => setV((s) => ({ ...s, [k]: val }));

  // warn before leaving with unsaved changes
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const toggleChannel = (e: NotifyEvent, c: Channel, on: boolean) =>
    set("channelMatrix", {
      ...v.channelMatrix,
      [e]: on ? CHANNELS.filter((x) => x === c || v.channelMatrix[e].includes(x)) : v.channelMatrix[e].filter((x) => x !== c),
    });

  const toggleFreq = (e: NotifyEvent, f: Frequency, on: boolean) => {
    const cur = v.frequencyMatrix[role][e];
    set("frequencyMatrix", {
      ...v.frequencyMatrix,
      [role]: {
        ...v.frequencyMatrix[role],
        [e]: on ? FREQUENCIES.filter((x) => x === f || cur.includes(x)) : cur.filter((x) => x !== f),
      },
    });
  };

  const save = () =>
    start(async () => {
      const res = await saveNotificationsAction(v);
      if (!res.ok) return void toast.error(res.error);
      setSaved(v);
      toast.success("Notification settings saved");
    });

  const xpert = provider.name === "xpertapi";
  const waIncomplete = !xpert && v.notifyWhatsapp && (!v.whatsapp.phoneNumberId || !v.whatsapp.templateName);
  const tzLabel = timezone.replace(/_/g, " ");

  return (
    <div className="max-w-4xl space-y-4 pb-4">
      <SectionHeader title="Notifications" description="Which messages go out, on which channels, and when" />

      <SettingsCard title="Channels" id="channels" description="The in-app inbox is always on. These switches turn whole channels on or off for everyone.">
        <ul className="divide-y">
          {master(provider).map((m) => (
            <li key={m.key} className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
              <div>
                <div className="text-sm font-medium" id={`ch-${m.key}`}>
                  {CHANNEL_LABEL[m.channel]}
                </div>
                <div className="text-xs text-muted-foreground">{m.hint}</div>
              </div>
              <Switch aria-labelledby={`ch-${m.key}`} checked={v[m.key]} onCheckedChange={(c) => set(m.key, c)} />
            </li>
          ))}
        </ul>
      </SettingsCard>

      <SettingsCard title="Daily messages" id="daily" description={`Sent every working day at these times (${tzLabel}).`}>
        <ul className="divide-y">
          <li className="flex flex-col gap-2 pb-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium" id="d-morning">
                Morning pending-task reminder
              </div>
              <div className="text-xs text-muted-foreground">Everyone gets a list of their overdue and due tasks.</div>
            </div>
            <div className="flex items-center justify-between gap-3 sm:justify-end">
              <Input
                type="time"
                aria-label="Morning reminder time"
                className="w-32"
                value={v.morningReminderTime}
                disabled={!v.morningReminderEnabled}
                onChange={(e) => set("morningReminderTime", e.target.value)}
              />
              <Switch aria-labelledby="d-morning" checked={v.morningReminderEnabled} onCheckedChange={(c) => set("morningReminderEnabled", c)} />
            </div>
          </li>
          <li className="flex flex-col gap-2 pt-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium" id="d-report">
                Daily task report
              </div>
              <div className="text-xs text-muted-foreground">An end-of-day summary of what was done, what&apos;s pending and what&apos;s late.</div>
            </div>
            <div className="flex items-center justify-between gap-3 sm:justify-end">
              <Input
                type="time"
                aria-label="Daily report time"
                className="w-32"
                value={v.dailyReportTime}
                disabled={!v.dailyReportEnabled}
                onChange={(e) => set("dailyReportTime", e.target.value)}
              />
              <Switch aria-labelledby="d-report" checked={v.dailyReportEnabled} onCheckedChange={(c) => set("dailyReportEnabled", c)} />
            </div>
          </li>
        </ul>
      </SettingsCard>

      <SettingsCard
        title="Default reminders for new tasks"
        id="default-reminders"
        description="Filled in on every new task. Whoever creates the task can change or remove them."
      >
        <RemindersEditor value={v.defaultReminders} onChange={(r) => set("defaultReminders", r)} />
      </SettingsCard>

      <SettingsCard title="Channels for each event" id="matrix" description="Tick where each kind of update should be sent. A switched-off channel sends nothing.">
        <div className="-mx-4 overflow-x-auto px-4">
          <table className="w-full min-w-[20rem] text-sm">
            <thead>
              <tr className="border-b text-xs text-muted-foreground">
                <th className="py-2 pr-2 text-left font-medium">Event</th>
                <th className="px-1 py-2 font-medium sm:px-2">In-app</th>
                {CHANNELS.map((c) => (
                  <th key={c} className={cn("px-1 py-2 font-medium sm:px-2", !v[masterKey[c]] && "opacity-50")}>
                    {c === "push" ? (
                      <>
                        <span className="sm:hidden">Push</span>
                        <span className="hidden sm:inline">{CHANNEL_LABEL[c]}</span>
                      </>
                    ) : (
                      CHANNEL_LABEL[c]
                    )}
                    {!v[masterKey[c]] && <span className="block text-[0.65rem] font-normal">switched off</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {NOTIFY_EVENTS.map((e) => (
                <tr key={e}>
                  <td className="py-2 pr-2">{NOTIFY_EVENT_LABEL[e]}</td>
                  <Cell label={`${NOTIFY_EVENT_LABEL[e]}: in-app (always on)`} checked disabled />
                  {CHANNELS.map((c) => (
                    <Cell
                      key={c}
                      label={`${NOTIFY_EVENT_LABEL[e]}: ${CHANNEL_LABEL[c]}`}
                      checked={v.channelMatrix[e].includes(c)}
                      onChange={(on) => toggleChannel(e, c, on)}
                    />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SettingsCard>

      <SettingsCard
        title="By role and task frequency"
        id="freq"
        description="Untick a box to stop email, WhatsApp and push messages about that event for tasks that repeat that way, for people with this role. The in-app inbox still shows them."
      >
        <div role="tablist" aria-label="Role" className="mb-3 flex gap-1 overflow-x-auto border-b">
          {ROLES.map((r) => (
            <button
              key={r}
              type="button"
              role="tab"
              aria-selected={role === r}
              aria-controls="freq-panel"
              onClick={() => setRole(r)}
              className={cn(
                "-mb-px border-b-2 px-3 py-2 text-sm whitespace-nowrap transition-colors",
                role === r ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {ROLE_LABEL[r]}
            </button>
          ))}
        </div>
        <div id="freq-panel" role="tabpanel" aria-label={ROLE_LABEL[role]} className="-mx-4 overflow-x-auto px-4">
          <table className="w-full min-w-[40rem] text-sm">
            <thead>
              <tr className="border-b text-xs text-muted-foreground">
                <th className="py-2 pr-2 text-left font-medium">Event</th>
                {FREQUENCIES.map((f) => (
                  <th key={f} className="px-2 py-2 font-medium whitespace-nowrap">
                    {FREQ_SHORT[f]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {NOTIFY_EVENTS.map((e) => (
                <tr key={e}>
                  <td className="py-2 pr-2">{NOTIFY_EVENT_LABEL[e]}</td>
                  {FREQUENCIES.map((f) => (
                    <Cell
                      key={f}
                      label={`${ROLE_LABEL[role]}, ${NOTIFY_EVENT_LABEL[e]}, ${FREQUENCY_LABEL[f]} tasks`}
                      checked={v.frequencyMatrix[role][e].includes(f)}
                      onChange={(on) => toggleFreq(e, f, on)}
                    />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SettingsCard>

      {xpert ? (
        <SettingsCard
          title="WhatsApp (XpertApi)"
          id="whatsapp"
          description="Messages go out as plain text from the WhatsApp number linked to your XpertApi session, to the phone number on each person's profile."
        >
          <div className="flex items-start gap-2 text-sm">
            {provider.xpertApiSet ? (
              <>
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-st-done" />
                <span>XpertApi is set up on the server.</span>
              </>
            ) : (
              <>
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-st-pending" />
                <span className="text-muted-foreground">
                  Not set up yet. Set <code className="rounded bg-muted px-1 font-mono text-xs">XPERTAPI_USER_ID</code>,{" "}
                  <code className="rounded bg-muted px-1 font-mono text-xs">XPERTAPI_SESSION</code> and{" "}
                  <code className="rounded bg-muted px-1 font-mono text-xs">XPERTAPI_API_KEY</code> in the server&apos;s environment and
                  restart the app; the key is never stored in the database. Until then no WhatsApp messages go out.
                </span>
              </>
            )}
          </div>
        </SettingsCard>
      ) : (
        <SettingsCard
          title="WhatsApp Business (Cloud API)"
          id="whatsapp"
          description="Messages go out as an approved template from your own WhatsApp Business number."
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="wa-phone">Phone number ID</Label>
              <Input
                id="wa-phone"
                inputMode="numeric"
                value={v.whatsapp.phoneNumberId}
                placeholder="e.g. 105954558954427"
                onChange={(e) => set("whatsapp", { ...v.whatsapp, phoneNumberId: e.target.value.trim() })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wa-template">Template name</Label>
              <Input
                id="wa-template"
                value={v.whatsapp.templateName}
                placeholder="e.g. task_update"
                onChange={(e) => set("whatsapp", { ...v.whatsapp, templateName: e.target.value.trim() })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wa-lang">Template language</Label>
              <Input
                id="wa-lang"
                value={v.whatsapp.templateLang}
                placeholder="en"
                onChange={(e) => set("whatsapp", { ...v.whatsapp, templateLang: e.target.value.trim() })}
              />
            </div>
          </div>
          <div className="mt-3 flex items-start gap-2 text-sm">
            {provider.tokenSet ? (
              <>
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-st-done" />
                <span>The access token is set on the server.</span>
              </>
            ) : (
              <>
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-st-pending" />
                <span className="text-muted-foreground">
                  No access token yet. Set <code className="rounded bg-muted px-1 font-mono text-xs">WHATSAPP_TOKEN</code> in the server&apos;s environment
                  and restart the app; it is never stored in the database.
                </span>
              </>
            )}
          </div>
          {waIncomplete && <p className="mt-2 text-sm text-destructive">WhatsApp is switched on: add the phone number ID and template name.</p>}
        </SettingsCard>
      )}

      <div
        className={cn(
          "sticky bottom-3 z-20 mr-16 flex items-center gap-1.5 rounded-lg border bg-background/95 p-2 pl-3 shadow-lg backdrop-blur transition-opacity sm:gap-2",
          dirty ? "opacity-100" : "pointer-events-none opacity-0",
        )}
        aria-hidden={!dirty}
      >
        <span className="mr-auto min-w-0 truncate text-sm text-muted-foreground">
          Unsaved changes
        </span>
        <Button variant="ghost" size="sm" disabled={busy || !dirty} onClick={() => setV(saved)}>
          Discard
        </Button>
        <Button size="sm" disabled={busy || !dirty} onClick={save}>
          {busy && <Loader2 className="animate-spin" />}
          Save changes
        </Button>
      </div>
    </div>
  );
}

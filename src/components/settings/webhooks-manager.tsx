"use client";

import { KeyRound, Loader2, MoreHorizontal, Pencil, Plus, Send, Trash2, Webhook } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  createWebhookAction,
  deleteWebhookAction,
  rotateWebhookSecretAction,
  setWebhookActiveAction,
  testWebhookAction,
  updateWebhookAction,
} from "@/app/(app)/settings/integrations/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { relative } from "@/lib/time";
import { NOTIFY_EVENT_LABEL, NOTIFY_EVENTS, type NotifyEvent } from "@/lib/types";
import { cn } from "@/lib/utils";
import { SecretDialog } from "./secret-reveal";
import { SettingsCard } from "./section-header";

type Hook = {
  id: string;
  name: string;
  url: string;
  events: string[];
  active: boolean;
  createdAt: string;
  last: { status: string; error: string | null; event: string; at: string } | null;
};
type FormValues = { name: string; url: string; events: string[]; active: boolean };

const EVENTS = NOTIFY_EVENTS.filter((e) => e !== "daily_pending");
const blank: FormValues = { name: "", url: "", events: [...EVENTS], active: true };

const STATUS_TEXT: Record<string, string> = { queued: "Waiting to send", sent: "Delivered", failed: "Failed", skipped: "Skipped" };

function LastDelivery({ last }: { last: Hook["last"] }) {
  if (!last) return <span>No deliveries in the last 30 days</span>;
  const tone = last.status === "sent" ? "text-st-done" : last.status === "failed" ? "text-destructive" : "text-muted-foreground";
  return (
    <span className="min-w-0">
      Last {last.event === "test" ? "test" : "delivery"}: <span className={cn("font-medium", tone)}>{STATUS_TEXT[last.status] ?? last.status}</span>{" "}
      {relative(last.at)}
      {last.status === "failed" && last.error && <span className="block truncate text-destructive/80">{last.error}</span>}
    </span>
  );
}

function VerifyHelp() {
  return (
    <div className="space-y-2 rounded-md bg-muted/60 p-3 text-xs">
      <p className="font-medium">Checking that a request came from us</p>
      <p className="text-muted-foreground">
        Every request has an <code className="font-mono">X-Webhook-Timestamp</code> header and an{" "}
        <code className="font-mono">X-Webhook-Signature</code> header of the form <code className="font-mono">sha256=&lt;hex&gt;</code>. Compute an
        HMAC-SHA256 of the timestamp, a dot and the raw request body, using this secret as the key, and compare. Reject timestamps more than a few
        minutes old.
      </p>
      <pre className="overflow-x-auto rounded bg-background p-2 font-mono text-[0.7rem] leading-relaxed">{`const expected = "sha256=" + crypto
  .createHmac("sha256", secret)
  .update(\`\${req.headers["x-webhook-timestamp"]}.\${rawBody}\`)
  .digest("hex");
// compare with crypto.timingSafeEqual against X-Webhook-Signature`}</pre>
    </div>
  );
}

export function WebhooksManager({ hooks, allowHttp }: { hooks: Hook[]; allowHttp: boolean }) {
  const [form, setForm] = useState<{ id: string | null; values: FormValues } | null>(null);
  const [secret, setSecret] = useState<{ name: string; value: string } | null>(null);
  const [showSecret, setShowSecret] = useState(false);
  const [deleting, setDeleting] = useState<Hook | null>(null);
  const [rotating, setRotating] = useState<Hook | null>(null);
  const [busy, start] = useTransition();

  const urlHint = allowHttp ? "https:// address (http:// is allowed while the app runs on localhost)." : "Must start with https://";

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const { id, values } = form;
    start(async () => {
      if (id) {
        const res = await updateWebhookAction(id, values);
        if (!res.ok) return void toast.error(res.error);
        toast.success("Webhook saved");
        setForm(null);
      } else {
        const res = await createWebhookAction(values);
        if (!res.ok) return void toast.error(res.error);
        setForm(null);
        setSecret({ name: values.name, value: res.data.secret });
                  setShowSecret(true);
      }
    });
  };

  const quick = (fn: () => Promise<{ ok: boolean; error?: string }>, ok: string) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) return void toast.error(res.error ?? "Something went wrong.");
      toast.success(ok);
    });

  const toggleEvent = (ev: NotifyEvent, on: boolean) =>
    form && setForm({ ...form, values: { ...form.values, events: on ? EVENTS.filter((x) => x === ev || form.values.events.includes(x)) : form.values.events.filter((x) => x !== ev) } });

  return (
    <SettingsCard
      title="Webhooks"
      id="webhooks"
      description="We POST a signed JSON message to your URL whenever one of the chosen task events happens."
      action={
        <Button size="sm" onClick={() => setForm({ id: null, values: blank })}>
          <Plus /> Add webhook
        </Button>
      }
    >
      {hooks.length === 0 ? (
        <div className="grid place-items-center rounded-lg border border-dashed py-10 text-center">
          <Webhook className="size-7 text-muted-foreground" />
          <p className="mt-2 text-sm text-muted-foreground">No webhooks yet.</p>
        </div>
      ) : (
        <ul className="-my-2 divide-y">
          {hooks.map((h) => (
            <li key={h.id} className="flex items-start gap-3 py-3">
              <Switch
                className="mt-0.5"
                aria-label={`${h.name} active`}
                checked={h.active}
                disabled={busy}
                onCheckedChange={(on) => quick(() => setWebhookActiveAction(h.id, on), on ? `${h.name} turned on` : `${h.name} paused`)}
              />
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
                  <span className="truncate">{h.name}</span>
                  {!h.active && <span className="rounded bg-muted px-1.5 text-[0.7rem] font-normal text-muted-foreground">Paused</span>}
                </div>
                <div className="truncate font-mono text-xs text-muted-foreground" title={h.url}>
                  {h.url}
                </div>
                <div className="text-xs text-muted-foreground">
                  {h.events.length === 0 || h.events.length >= EVENTS.length
                    ? "All task events"
                    : h.events.map((e) => NOTIFY_EVENT_LABEL[e as NotifyEvent] ?? e).join(", ")}
                </div>
                <div className="text-xs text-muted-foreground">
                  <LastDelivery last={h.last} />
                </div>
              </div>
              <Button variant="outline" size="sm" className="hidden sm:inline-flex" disabled={busy} onClick={() => quick(() => testWebhookAction(h.id), "Test message queued")}>
                <Send /> Send test
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={`More for ${h.name}`}>
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem className="sm:hidden" onSelect={() => quick(() => testWebhookAction(h.id), "Test message queued")}>
                    <Send /> Send test
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setForm({ id: h.id, values: { name: h.name, url: h.url, events: h.events.length ? h.events : [...EVENTS], active: h.active } })}>
                    <Pencil /> Edit
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setRotating(h)}>
                    <KeyRound /> New signing secret
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(h)}>
                    <Trash2 /> Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{form?.id ? "Edit webhook" : "Add a webhook"}</DialogTitle>
            <DialogDescription>{form?.id ? "The signing secret stays the same." : "You'll see the signing secret once, after saving."}</DialogDescription>
          </DialogHeader>
          {form && (
            <form id="webhook-form" onSubmit={submit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="wh-name">Name *</Label>
                <Input
                  id="wh-name"
                  value={form.values.name}
                  maxLength={80}
                  placeholder="e.g. Accounts system"
                  onChange={(e) => setForm({ ...form, values: { ...form.values, name: e.target.value } })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wh-url">URL *</Label>
                <Input
                  id="wh-url"
                  type="url"
                  inputMode="url"
                  value={form.values.url}
                  placeholder="https://example.com/hooks/tasks"
                  onChange={(e) => setForm({ ...form, values: { ...form.values, url: e.target.value } })}
                />
                <p className="text-xs text-muted-foreground">{urlHint}</p>
              </div>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Events</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {EVENTS.map((ev) => (
                    <label key={ev} className="flex items-center gap-2 text-sm">
                      <Checkbox checked={form.values.events.includes(ev)} onCheckedChange={(on) => toggleEvent(ev, on)} />
                      {NOTIFY_EVENT_LABEL[ev]}
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>
                  <span className="font-medium">Active</span>
                  <span className="block text-xs text-muted-foreground">Paused webhooks receive nothing.</span>
                </span>
                <Switch checked={form.values.active} onCheckedChange={(active) => setForm({ ...form, values: { ...form.values, active } })} />
              </label>
            </form>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button type="submit" form="webhook-form" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              {form?.id ? "Save" : "Add webhook"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SecretDialog
        open={showSecret}
        onClose={() => setShowSecret(false)}
        title={`Signing secret for ${secret?.name ?? ""}`}
        description="Copy it into the receiving system now. For safety it won't be shown again; you can make a new one later."
        value={secret?.value ?? ""}
        label="Signing secret"
      >
        <VerifyHelp />
      </SecretDialog>

      <AlertDialog open={!!rotating} onOpenChange={(o) => !o && setRotating(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Make a new signing secret?</AlertDialogTitle>
            <AlertDialogDescription>
              The old secret stops working straight away, so update the receiving system with the new one.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const h = rotating!;
                start(async () => {
                  const res = await rotateWebhookSecretAction(h.id);
                  if (!res.ok) return void toast.error(res.error);
                  setSecret({ name: h.name, value: res.data.secret });
                  setShowSecret(true);
                });
              }}
            >
              Make new secret
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>Nothing more will be sent to this URL.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => deleting && quick(() => deleteWebhookAction(deleting.id), "Webhook deleted")}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsCard>
  );
}

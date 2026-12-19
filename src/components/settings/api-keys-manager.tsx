"use client";

import { KeySquare, Loader2, Plus } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { createApiKeyAction, revokeApiKeyAction } from "@/app/(app)/settings/integrations/actions";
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useWorkspace } from "@/components/workspace-context";
import { fmtDate, relative } from "@/lib/time";
import { cn } from "@/lib/utils";
import { SecretDialog } from "./secret-reveal";
import { SettingsCard } from "./section-header";

type Key = {
  id: string;
  name: string;
  prefix: string;
  createdBy: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

export function ApiKeysManager({ keys }: { keys: Key[] }) {
  const { workspace } = useWorkspace();
  const tz = workspace.timezone;
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [shown, setShown] = useState<{ name: string; key: string } | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [revoking, setRevoking] = useState<Key | null>(null);
  const [busy, start] = useTransition();

  const create = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const res = await createApiKeyAction({ name });
      if (!res.ok) return void toast.error(res.error);
      setCreating(false);
      setShown({ name: name.trim(), key: res.data.key });
      setShowKey(true);
      setName("");
    });
  };

  const revoke = (k: Key) =>
    start(async () => {
      const res = await revokeApiKeyAction(k.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(`Revoked ${k.name}`);
    });

  return (
    <SettingsCard
      title="API keys"
      id="api-keys"
      description={
        <>
          Let other software read and create tasks in this workspace. Send the key as{" "}
          <code className="rounded bg-muted px-1 font-mono">Authorization: Bearer &lt;key&gt;</code> to{" "}
          <code className="rounded bg-muted px-1 font-mono">/api/v1/tasks</code>; endpoints and examples are in{" "}
          <code className="rounded bg-muted px-1 font-mono">docs/API.md</code> in the app&apos;s source.
        </>
      }
      action={
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus /> Create key
        </Button>
      }
    >
      {keys.length === 0 ? (
        <div className="grid place-items-center rounded-lg border border-dashed py-10 text-center">
          <KeySquare className="size-7 text-muted-foreground" />
          <p className="mt-2 text-sm text-muted-foreground">No API keys yet.</p>
        </div>
      ) : (
        <ul className="-my-2 divide-y">
          {keys.map((k) => (
            <li key={k.id} className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 py-3", k.revokedAt && "text-muted-foreground")}>
              <div className="min-w-0 flex-1 basis-56">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <span className="truncate">{k.name}</span>
                  {k.revokedAt && <span className="rounded bg-muted px-1.5 text-[0.7rem] font-normal">Revoked {fmtDate(k.revokedAt, tz)}</span>}
                </div>
                <div className="font-mono text-xs text-muted-foreground">{k.prefix}…</div>
              </div>
              <dl className="grid grid-cols-3 gap-x-4 text-xs sm:flex sm:gap-x-6">
                <div>
                  <dt className="text-muted-foreground">Created by</dt>
                  <dd className="truncate">{k.createdBy}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Created</dt>
                  <dd>{fmtDate(k.createdAt, tz)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Last used</dt>
                  <dd title={k.lastUsedAt ?? undefined}>{k.lastUsedAt ? relative(k.lastUsedAt) : "Never"}</dd>
                </div>
              </dl>
              {!k.revokedAt && (
                <Button variant="outline" size="sm" className="text-destructive" disabled={busy} onClick={() => setRevoking(k)}>
                  Revoke
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create an API key</DialogTitle>
            <DialogDescription>Name it after the system that will use it. Treat it like a password: whoever holds it can use the API for this workspace.</DialogDescription>
          </DialogHeader>
          <form id="api-key-form" onSubmit={create} className="space-y-1.5">
            <Label htmlFor="key-name">Name *</Label>
            <Input id="key-name" value={name} maxLength={80} placeholder="e.g. Accounts system" onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreating(false)}>
              Cancel
            </Button>
            <Button type="submit" form="api-key-form" disabled={busy || !name.trim()}>
              {busy && <Loader2 className="animate-spin" />}
              Create key
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SecretDialog
        open={showKey}
        onClose={() => setShowKey(false)}
        title={`API key for ${shown?.name ?? ""}`}
        description="Copy it now and keep it somewhere safe. We only store a fingerprint of it, so it can't be shown again."
        value={shown?.key ?? ""}
        label="API key"
      />

      <AlertDialog open={!!revoking} onOpenChange={(o) => !o && setRevoking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke {revoking?.name}?</AlertDialogTitle>
            <AlertDialogDescription>Anything using this key stops working straight away. This can&apos;t be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => revoking && revoke(revoking)}>
              Revoke key
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsCard>
  );
}

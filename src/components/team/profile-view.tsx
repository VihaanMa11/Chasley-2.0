"use client";

import { Camera, Laptop, Loader2, LogOut, Smartphone, Trash2 } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { changePasswordAction, setAvatarAction, signOutOtherDevicesAction, updateProfileAction } from "@/app/(app)/profile/actions";
import { SettingsCard } from "@/components/settings/section-header";
import { PushOptIn } from "@/components/push-opt-in";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UserAvatar } from "@/components/user-avatar";
import { fmtDateTime } from "@/lib/time";
import type { Role } from "@/lib/types";
import { PasswordInput } from "./password-input";
import { RoleBadge } from "./role-badge";

type Profile = { firstName: string; lastName: string; email: string; countryCode: string; phone: string; avatarUrl: string | null };
type Device = { key: string; current: boolean; createdAt: string; userAgent: string | null; ip: string | null };

const MAX_AVATAR_MB = 5;

/** "Chrome on Windows" from a user-agent string; good enough to recognise a device. */
function describeDevice(ua: string | null): { label: string; mobile: boolean } {
  if (!ua) return { label: "Unknown device", mobile: false };
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "Browser";
  const os = /Android/.test(ua)
    ? "Android"
    : /iPhone|iPad|iPod/.test(ua)
      ? "iOS"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X|Macintosh/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  return { label: os ? `${browser} on ${os}` : browser, mobile: /Mobi|Android|iPhone/.test(ua) };
}

export function ProfileView({
  profile,
  role,
  customRoleName,
  timezone,
  devices,
}: {
  profile: Profile;
  role: Role;
  customRoleName: string | null;
  timezone: string;
  devices: Device[];
}) {
  const [v, setV] = useState({ firstName: profile.firstName, lastName: profile.lastName, countryCode: profile.countryCode, phone: profile.phone });
  const [saved, setSaved] = useState(v);
  const [avatar, setAvatar] = useState(profile.avatarUrl);
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [busy, start] = useTransition();
  const [pwBusy, startPw] = useTransition();
  const [avBusy, startAv] = useTransition();
  const [devBusy, startDev] = useTransition();
  const file = useRef<HTMLInputElement>(null);
  const dirty = JSON.stringify(v) !== JSON.stringify(saved);
  const name = `${v.firstName} ${v.lastName}`.trim() || profile.email;
  const others = devices.filter((d) => !d.current).length;
  const [allDevices, setAllDevices] = useState(false);
  // this device first, then the most recent others
  const listed = [...devices.filter((d) => d.current), ...devices.filter((d) => !d.current)];
  const shown = allDevices ? listed : listed.slice(0, 5);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const res = await updateProfileAction(v);
      if (!res.ok) return void toast.error(res.error);
      setSaved(v);
      toast.success("Profile saved");
    });
  };

  const upload = (f: File) => {
    if (!/^image\/(png|jpeg|gif|webp)$/.test(f.type)) return void toast.error("Pick a PNG, JPG, GIF or WebP image.");
    if (f.size > MAX_AVATAR_MB * 1024 * 1024) return void toast.error(`Pick an image under ${MAX_AVATAR_MB} MB.`);
    startAv(async () => {
      const body = new FormData();
      body.append("file", f);
      const r = await fetch("/api/uploads", { method: "POST", body });
      const data = (await r.json().catch(() => ({}))) as { storageKey?: string; error?: string };
      if (!r.ok || !data.storageKey) return void toast.error(data.error ?? "Upload failed. Try again.");
      const res = await setAvatarAction(data.storageKey);
      if (!res.ok) return void toast.error(res.error);
      setAvatar(res.data);
      toast.success("Photo updated");
    });
  };

  const removeAvatar = () =>
    startAv(async () => {
      const res = await setAvatarAction(null);
      if (!res.ok) return void toast.error(res.error);
      setAvatar(null);
      toast.success("Photo removed");
    });

  const changePassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (pw.next !== pw.confirm) return void toast.error("The new passwords don't match.");
    startPw(async () => {
      const res = await changePasswordAction({ current: pw.current, next: pw.next });
      if (!res.ok) return void toast.error(res.error);
      setPw({ current: "", next: "", confirm: "" });
      toast.success("Password changed", { description: others ? "Your other devices were signed out." : undefined });
    });
  };

  const signOutOthers = () =>
    startDev(async () => {
      const res = await signOutOtherDevicesAction();
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.data ? `Signed out of ${res.data} other device${res.data === 1 ? "" : "s"}` : "No other devices were signed in");
    });

  return (
    <div className="max-w-3xl space-y-4 pb-16">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">My profile</h1>
        <p className="text-sm text-muted-foreground">Your name, photo, phone and sign-in</p>
      </div>

      <SettingsCard title="Your details" id="details">
        <form onSubmit={save} className="space-y-5">
          <div className="flex flex-wrap items-center gap-4">
            <UserAvatar name={name} src={avatar} className="size-16 text-base [&_[data-slot=avatar-fallback]]:text-lg" />
            <div className="space-y-1.5">
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" disabled={avBusy} onClick={() => file.current?.click()}>
                  {avBusy ? <Loader2 className="animate-spin" /> : <Camera />}
                  {avatar ? "Change photo" : "Add photo"}
                </Button>
                {avatar && (
                  <Button type="button" variant="ghost" size="sm" disabled={avBusy} onClick={removeAvatar}>
                    <Trash2 /> Remove
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">PNG, JPG, GIF or WebP, up to {MAX_AVATAR_MB} MB.</p>
            </div>
            <input
              ref={file}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              className="sr-only"
              aria-label="Profile photo"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) upload(f);
              }}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="p-first">First name *</Label>
              <Input id="p-first" value={v.firstName} maxLength={60} required onChange={(e) => setV({ ...v, firstName: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="p-last">Last name</Label>
              <Input id="p-last" value={v.lastName} maxLength={60} onChange={(e) => setV({ ...v, lastName: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="p-phone">Mobile</Label>
              <div className="flex gap-2">
                <Input
                  aria-label="Country code"
                  value={v.countryCode}
                  maxLength={5}
                  inputMode="tel"
                  className="w-20"
                  onChange={(e) => setV({ ...v, countryCode: e.target.value })}
                />
                <Input
                  id="p-phone"
                  type="tel"
                  inputMode="tel"
                  value={v.phone}
                  maxLength={20}
                  placeholder="Phone number"
                  onChange={(e) => setV({ ...v, phone: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="p-email">Email</Label>
              <Input id="p-email" value={profile.email} disabled readOnly />
              <p className="text-xs text-muted-foreground">Ask an admin to change the email you sign in with.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              Role <RoleBadge role={role} customName={customRoleName} />
            </span>
            <div className="flex gap-2">
              {dirty && (
                <Button type="button" variant="ghost" disabled={busy} onClick={() => setV(saved)}>
                  Discard
                </Button>
              )}
              <Button type="submit" disabled={busy || !dirty}>
                {busy && <Loader2 className="animate-spin" />}
                Save changes
              </Button>
            </div>
          </div>
        </form>
      </SettingsCard>

      <SettingsCard title="Password" id="password" description="Changing it signs you out on your other devices.">
        <form onSubmit={changePassword} className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2 sm:max-w-[calc(50%-0.5rem)]">
            <Label htmlFor="pw-current">Current password</Label>
            <PasswordInput id="pw-current" value={pw.current} onChange={(x) => setPw({ ...pw, current: x })} autoComplete="current-password" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pw-new">New password</Label>
            <PasswordInput id="pw-new" value={pw.next} onChange={(x) => setPw({ ...pw, next: x })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pw-confirm">Repeat new password</Label>
            <PasswordInput id="pw-confirm" value={pw.confirm} onChange={(x) => setPw({ ...pw, confirm: x })} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
            <p className="text-xs text-muted-foreground">At least 8 characters.</p>
            <Button type="submit" disabled={pwBusy || !pw.current || pw.next.length < 8 || !pw.confirm}>
              {pwBusy && <Loader2 className="animate-spin" />}
              Change password
            </Button>
          </div>
        </form>
      </SettingsCard>

      <SettingsCard
        title="Browser notifications"
        id="push"
        description="Get task alerts on this device even when the app isn't open. Turn it on separately on each device."
      >
        <PushOptIn />
      </SettingsCard>

      <SettingsCard
        title="Signed-in devices"
        id="devices"
        description={others ? `You're also signed in on ${others} other device${others === 1 ? "" : "s"}.` : "This is the only device signed in."}
        action={
          <Button type="button" variant="outline" size="sm" disabled={devBusy || others === 0} onClick={signOutOthers}>
            {devBusy ? <Loader2 className="animate-spin" /> : <LogOut />}
            Sign out other devices
          </Button>
        }
      >
        <ul className="divide-y">
          {shown.map((d) => {
            const { label, mobile } = describeDevice(d.userAgent);
            const Icon = mobile ? Smartphone : Laptop;
            return (
              <li key={d.key} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="truncate">{label}</span>
                    {d.current && <span className="rounded bg-accent px-1.5 py-0.5 text-[0.65rem] font-medium text-accent-foreground">This device</span>}
                  </div>
                  {/* absolute time: renders the same on the server and in the browser */}
                  <div className="truncate text-xs text-muted-foreground">
                    Signed in {fmtDateTime(d.createdAt, timezone)}
                    {d.ip ? ` · ${d.ip}` : ""}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        {listed.length > shown.length && (
          <Button type="button" variant="link" size="sm" className="mt-1 h-auto px-0" onClick={() => setAllDevices(true)}>
            Show {listed.length - shown.length} more
          </Button>
        )}
      </SettingsCard>
    </div>
  );
}

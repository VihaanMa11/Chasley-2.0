"use client";

import { BellOff, BellRing } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type State = "checking" | "unavailable" | "off" | "on" | "blocked";

function supported() {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window &&
    window.isSecureContext
  );
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function post(path: string, body: unknown) {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

async function currentSubscription() {
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/**
 * "Turn on browser notifications": registers /sw.js and subscribes this browser to Web Push.
 * Renders nothing when the browser can't do push or the server has no VAPID keys.
 */
export function PushOptIn({ className }: { className?: string }) {
  const [state, setState] = useState<State>("checking");
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const done = (s: State) => !cancelled && setState(s);
    if (!supported()) {
      Promise.resolve().then(() => done("unavailable"));
      return () => {
        cancelled = true;
      };
    }
    fetch("/api/push/key", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return done("unavailable");
        const { publicKey: key } = (await res.json()) as { publicKey?: string };
        if (!key) return done("unavailable");
        if (!cancelled) setPublicKey(key);
        if (Notification.permission === "denied") return done("blocked");
        const sub = await currentSubscription();
        // re-send an existing subscription so the server has it even if it was cleaned up
        if (sub) await post("/api/push/subscribe", sub.toJSON()).catch(() => {});
        done(sub && Notification.permission === "granted" ? "on" : "off");
      })
      .catch(() => done("unavailable"));
    return () => {
      cancelled = true;
    };
  }, []);

  async function turnOn() {
    if (!publicKey) return;
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "blocked" : "off");
        return;
      }
      await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
      await post("/api/push/subscribe", sub.toJSON());
      setState("on");
      toast.success("Browser notifications are on.");
    } catch {
      toast.error("Couldn't turn on browser notifications. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    try {
      const sub = await currentSubscription();
      if (sub) {
        await post("/api/push/unsubscribe", { endpoint: sub.endpoint }).catch(() => {});
        await sub.unsubscribe();
      }
      setState("off");
      toast.success("Browser notifications are off for this browser.");
    } catch {
      toast.error("Couldn't turn off browser notifications.");
    } finally {
      setBusy(false);
    }
  }

  if (state === "checking") return null;
  if (state === "unavailable")
    return (
      <p className={cn("text-sm text-muted-foreground", className)}>
        Not available here. Either this browser doesn&apos;t support it (on iPhone, add the app to your Home Screen first),
        or your admin hasn&apos;t set up push keys on the server yet.
      </p>
    );

  if (state === "blocked")
    return (
      <p className={cn("flex items-center gap-2 text-sm text-muted-foreground", className)}>
        <BellOff className="size-4 shrink-0" aria-hidden />
        Notifications are blocked for this site. Allow them in your browser&apos;s site settings.
      </p>
    );

  if (state === "on")
    return (
      <div className={cn("flex items-center gap-2 text-sm", className)}>
        <BellRing className="size-4 shrink-0 text-primary" aria-hidden />
        <span>Browser notifications are on</span>
        <Button variant="link" size="sm" className="h-auto px-1" onClick={turnOff} disabled={busy}>
          Turn off
        </Button>
      </div>
    );

  return (
    <Button variant="outline" size="sm" className={className} onClick={turnOn} disabled={busy}>
      <BellRing aria-hidden />
      Turn on browser notifications
    </Button>
  );
}

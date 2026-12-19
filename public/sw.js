/* Service worker for browser (Web Push) notifications. Registered by PushOptIn at scope "/". */

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = typeof data.title === "string" && data.title ? data.title : "New notification";
  const options = {
    body: typeof data.body === "string" ? data.body : "",
    icon: "/icon.svg",
    badge: "/icon.svg",
    data: { url: typeof data.url === "string" && data.url ? data.url : "/" },
  };
  if (typeof data.tag === "string" && data.tag) {
    options.tag = data.tag;
    options.renotify = true;
  }
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  let target;
  try {
    target = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin);
  } catch {
    target = new URL("/", self.location.origin);
  }
  // only ever open pages of this app
  if (target.origin !== self.location.origin) target = new URL(target.pathname + target.search, self.location.origin);

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const exact = windows.find((c) => c.url === target.href);
      if (exact) return exact.focus();
      const ours = windows.find((c) => new URL(c.url).origin === self.location.origin);
      if (ours) {
        await ours.focus();
        if ("navigate" in ours) return ours.navigate(target.href).catch(() => self.clients.openWindow(target.href));
        return;
      }
      return self.clients.openWindow(target.href);
    })(),
  );
});

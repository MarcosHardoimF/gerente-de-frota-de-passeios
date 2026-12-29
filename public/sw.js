/* Shows ride alerts. It caches nothing, so the app is always the published version. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let m = {};
  try {
    m = e.data.json();
  } catch {
    // iPhone requires every push to show something.
  }
  e.waitUntil(
    self.registration.showNotification(m.title || "DJ’s CARS", {
      body: m.body || "",
      tag: m.tag || "general",
      renotify: true,
      icon: "/app-512.png",
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((open) => (open[0] ? open[0].focus() : self.clients.openWindow("/"))),
  );
});

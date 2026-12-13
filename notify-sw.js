// Service worker used only to show "Phragmites nearby" notifications (nearby.js): phones can't show
// a notification without one. It doesn't cache anything or touch any requests.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
// Tapping the notification brings the map back.
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    const page = list.find((c) => /map\.html/.test(c.url));
    return page ? page.focus() : self.clients.openWindow("map.html");
  }));
});

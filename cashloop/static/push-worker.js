// Push only. This worker does not intercept requests or cache financial data.
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let inbox = false, tax = false, health = false;
  try {
    const kind = event.data?.json()?.kind;
    inbox = kind === "inbox";
    tax = kind === "tax";
    health = kind === "health";
  } catch {
    // Always display a notification even if payload parsing fails.
  }
  event.waitUntil(self.registration.showNotification("Cashloop", {
    body: health ? "Im Finanzcheck gibt es neue Hinweise." : tax ? "Ein Vorgang wartet auf dich." : inbox ? "Im Eingang sind neue Inhalte verfügbar." : "Deine Testnachricht ist angekommen.",
    tag: health ? "cashloop-health" : tax ? "cashloop-tax" : inbox ? "cashloop-inbox" : "cashloop-test",
    icon: "/static/app-icon.png",
    data: { inbox, tax, health },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.health ? "/finanzcheck" : event.notification.data?.tax ? "/steuern" : event.notification.data?.inbox ? "/eingang" : "/benachrichtigungen", self.location.origin);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find((client) => client.url === url.href) ||
      windows.find((client) => new URL(client.url).origin === url.origin);
    if (existing) {
      const destination = existing.url === url.href ? existing : await existing.navigate(url.href).catch(() => null);
      if (destination) return destination.focus();
    }
    return self.clients.openWindow(url.href);
  })());
});

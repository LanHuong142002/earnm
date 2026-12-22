/* earnm service worker: shows Web Push reminders. Plain JS, no imports, no inline scripts. */

/** A url that resolves to this origin, as a path; anything else (`//host`, `/\host`, other schemes) is the home page. */
function sameOriginPath(value) {
  if (typeof value !== "string" || value.charAt(0) !== "/") return "/";
  try {
    var resolved = new URL(value, self.location.origin);
    if (resolved.origin !== self.location.origin) return "/";
    return resolved.pathname + resolved.search + resolved.hash;
  } catch (e) {
    return "/";
  }
}

/** Reads the push payload `{ title, body, data, url }`; anything unreadable still shows a plain notification. */
function readPush(event) {
  var payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (e) {
    payload = {};
  }
  var data = payload.data && typeof payload.data === "object" ? payload.data : {};
  var url = sameOriginPath(payload.url);
  return {
    title: typeof payload.title === "string" && payload.title !== "" ? payload.title : "earnm",
    options: {
      body: typeof payload.body === "string" ? payload.body : "",
      icon: "/icon-512.png",
      badge: "/apple-touch-icon.png",
      // The same tag replaces a notification, so one occurrence is never shown twice.
      tag: typeof data.tag === "string" && data.tag !== "" ? data.tag : url,
      data: { url: url },
    },
  };
}

self.addEventListener("install", function () {
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", function (event) {
  var n = readPush(event);
  event.waitUntil(self.registration.showNotification(n.title, n.options));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var url = event.notification.data && event.notification.data.url ? event.notification.data.url : "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        var client = list[i];
        if (client.url.indexOf(self.location.origin) === 0 && "focus" in client) {
          return client.focus().then(function (focused) {
            return focused && "navigate" in focused ? focused.navigate(url) : undefined;
          });
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});

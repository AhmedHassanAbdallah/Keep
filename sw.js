// Offline support: cache the app shell, serve cache-first, refresh in background.
const CACHE = "keep-workbook-v11";
const ASSETS = [
  "./",
  "index.html",
  "css/style.css",
  "js/app.js",
  "js/pdf.js",
  "js/stock.js",
  "js/firebase-config.js",
  "vendor/firebase/firebase.js",
  "vendor/harfbuzz/index.mjs",
  "vendor/harfbuzz/harfbuzz.js",
  "vendor/harfbuzz/harfbuzz.wasm",
  "fonts/Cairo-Regular.ttf",
  "fonts/Cairo-SemiBold.ttf",
  "fonts/Cairo-Bold.ttf",
  "fonts/Cairo-ExtraBold.ttf",
  "manifest.webmanifest",
  "icons/icon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((cached) => {
      const network = fetch(e.request)
        .then((res) => {
          if (res.ok) caches.open(CACHE).then((c) => c.put(e.request, res.clone()));
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});

// Tapping a low-stock notification opens the app on the stock tab.
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const c = list.find((x) => "focus" in x);
      return c ? c.focus() : self.clients.openWindow("./");
    })
  );
});

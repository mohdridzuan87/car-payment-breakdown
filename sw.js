/* Offline cache for the Car Payment Breakdown app. Bump VERSION when files change. */
var VERSION = "breakdown-v19";
var FILES = ["./", "index.html", "style.css", "app.js", "models.js", "config.js", "drive.js", "vendor/jspdf.umd.min.js", "vendor/inter-pdf.js", "vendor/inter-var-latin.woff2",
  "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(FILES.map(function (u) { return new Request(u, { cache: "reload" }); })); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return; /* Google sign-in and Drive: never cached */
  /* network first so updates reach phones at once; cache is the offline fallback */
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then(function (res) {
    var copy = res.clone();
    caches.open(VERSION).then(function (c) { c.put(e.request, copy); });
    return res;
  }).catch(function () {
    return caches.match(e.request, { ignoreSearch: true }).then(function (hit) { return hit || caches.match("index.html"); });
  }));
});

const CACHE_NAME = "exif-editor-v3";

const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./css/style.css",
  "./scripts/main.js",
  "./scripts/state.js",
  "./scripts/ui.js",
  "./scripts/exifEditor.js",
  "./scripts/fileHandler.js",
  "./scripts/presets.js",
  "./scripts/filmPresets.js",
  "./scripts/i18n.js",
  "./scripts/version.js",
  "./favicon.ico",
  "./icons/icon-192.png",
];

const CDN_URLS = [
  "https://cdn.jsdelivr.net/npm/piexifjs",
  "https://cdn.jsdelivr.net/npm/jszip@3/dist/jszip.min.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll([...PRECACHE_URLS, ...CDN_URLS])));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("exif-editor-") && key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function putInCache(request, response) {
  if (response.ok && request.method === "GET") {
    const copy = response.clone();
    caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // Own files: network first so a new deploy shows up right away; cache keeps it working offline.
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(request)
        .then((response) => putInCache(request, response))
        .catch(() =>
          caches.match(request).then((cached) => cached || (request.mode === "navigate" ? caches.match("./index.html") : Response.error()))
        )
    );
    return;
  }

  // CDN libraries and fonts: cache first.
  if (url.hostname === "cdn.jsdelivr.net") {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then((response) => putInCache(request, response))));
  }
});

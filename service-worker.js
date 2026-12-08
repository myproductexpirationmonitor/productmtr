const CACHE_NAME = "monitoring-expiration-v10";

const APP_FILES = [
    "./index.html",
    "./style.css",
    "./app.js",
    "./supabase-config.js",
    "./manifest.json",
    "./icon-192.png",
    "./icon-512.png"
];

self.addEventListener("install", event => {
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache => cache.addAll(APP_FILES))
    );
});

self.addEventListener("activate", event => {
    event.waitUntil(
        caches.keys().then(cacheNames =>
            Promise.all(
                cacheNames
                    .filter(cacheName => cacheName !== CACHE_NAME)
                    .map(cacheName => caches.delete(cacheName))
            )
        )
    );
});

self.addEventListener("fetch", event => {
    if (event.request.method !== "GET") {
        return;
    }

    if (new URL(event.request.url).pathname.endsWith("/supabase-config.js")) {
        event.respondWith(fetch(event.request).then(response => {
            if (response.ok) caches.open(CACHE_NAME).then(cache => cache.put(event.request, response.clone()));
            return response;
        }).catch(() => caches.match(event.request).then(cached => cached || Response.error())));
        return;
    }

    const requestUrl = new URL(event.request.url);
    const isProductPhoto = requestUrl.hostname === "images.openfoodfacts.org";
    if (isProductPhoto) {
        event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
            if (response.ok || response.type === "opaque") {
                const copy = response.clone();
                caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
            }
            return response;
        })));
        return;
    }
    event.respondWith(
        caches.match(event.request).then(cachedResponse => {
            return cachedResponse || fetch(event.request);
        })
    );
});

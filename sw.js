const CACHE_NAME = "gezondheidsmetingen-v58";

self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(keys.filter(key => ["app-cache-v28", "app-cache-v29", "app-cache-v30"].includes(key) ||
            (key.startsWith("gezondheidsmetingen-v") && key !== CACHE_NAME))
            .map(key => caches.delete(key)));
        await self.clients.claim();
    })());
});

self.addEventListener("fetch", event => {
    const request = event.request;
    if (request.method !== "GET" || !request.url.startsWith(self.registration.scope)) return;
    if (request.mode === "navigate" || !["script", "style", "image", "font", "manifest"].includes(request.destination)) return;

    event.respondWith((async () => {
        let response;
        try {
            response = await fetch(request, { cache: "no-cache" });
        } catch {
            return (await caches.match(request, { cacheName: CACHE_NAME }).catch(() => null)) || Response.error();
        }
        if (response.ok && response.status !== 206) {
            try {
                const cache = await caches.open(CACHE_NAME);
                await cache.put(request, response.clone());
            } catch (error) {
                console.warn("Cache opslaan mislukt", error);
            }
        }
        return response;
    })());
});

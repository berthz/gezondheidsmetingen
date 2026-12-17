const CACHE_NAME = "app-cache-v15"; // 👈 verhoog bij updates


// installeren
self.addEventListener("install", event => {
    self.skipWaiting();
    event.waitUntil(Promise.resolve());
});

// activeren
self.addEventListener("activate", event => {
    clients.claim();

    event.waitUntil(
        caches.keys().then(keys => {
            return Promise.all(
                keys.map(key => {
                    if (key !== CACHE_NAME) {
                        return caches.delete(key);
                    }
                })
            );
        })
    );
});

// fetch
self.addEventListener("fetch", event => {

    // HTML altijd vers
    if (event.request.mode === "navigate") {
        event.respondWith(fetch(event.request));
        return;
    }

    // Cache API ondersteunt alleen GET-verzoeken via http(s), geen extensies of POST-verzoeken.
    const requestUrl = new URL(event.request.url);
    if (event.request.method !== "GET" || !["http:", "https:"].includes(requestUrl.protocol)) return;

    // rest
    event.respondWith(
        fetch(event.request, { cache: "no-store" })
            .then(response => {
                if (!response.ok) return response;
                return caches.open(CACHE_NAME).then(cache => {
                    cache.put(event.request, response.clone());
                    return response;
                });
            })
            .catch(() => caches.match(event.request))
    );
});

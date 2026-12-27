const CACHE_NAME = 'liquid-cipher-55234ff98b84';
const PRECACHE_ASSETS = [
    './',
    './index.html',
    './manifest.webmanifest',
    './src/audio/soundSynth.js',
    './src/core/board.js',
    './src/core/color.js',
    './src/core/constants.js',
    './src/core/daily.js',
    './src/core/describe.js',
    './src/core/difficulty.js',
    './src/core/fallbackLevels.js',
    './src/core/generator.js',
    './src/core/hash.js',
    './src/core/prng.js',
    './src/core/session.js',
    './src/core/solver.js',
    './src/core/stopwatch.js',
    './src/core/storage.js',
    './src/core/tasks.js',
    './src/main.js',
    './src/pwa.js',
    './src/render/layout.js',
    './src/render/pourMotion.js',
    './src/render/shapes.js',
    './src/render/stage.js',
    './src/render/tubePainter.js',
    './src/services/solverClient.js',
    './src/styles/components.css',
    './src/styles/main.css',
    './src/ui/dialogs.js',
    './src/ui/hud.js',
    './src/ui/input.js',
    './src/workers/solverWorker.js',
    './logo/favicon-32x32.png',
    './logo/android-chrome-192x192.png',
    './logo/android-chrome-512x512.png',
    './logo/apple-touch-icon.png',
    './logo/favicon.ico'
];
const PRECACHE_URLS = new Set(PRECACHE_ASSETS.map((path) => new URL(path, self.location.href).href));
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            return cache.addAll([...PRECACHE_URLS].map((url) => new Request(url, { cache: 'no-cache' })));
        })
    );
});
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames.map((name) => {
                    if (name !== CACHE_NAME) {
                        return caches.delete(name);
                    }
                })
            );
        }).then(() => self.clients.claim())
    );
});
self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (url.origin === self.location.origin) {
        url.search = '';
        url.hash = '';
        if (!PRECACHE_URLS.has(url.href)) return;
        event.respondWith(
            caches.open(CACHE_NAME)
                .then((cache) => cache.match(url.href))
                .then((cachedResponse) => cachedResponse || fetch(request))
        );
        return;
    }
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
        event.respondWith(
            caches.open(CACHE_NAME).then(async (cache) => {
                const cachedResponse = await cache.match(request, { ignoreVary: true });
                if (cachedResponse) return cachedResponse;
                try {
                    const networkResponse = await fetch(request);
                    if (networkResponse && networkResponse.status === 200) {
                        cache.put(request, networkResponse.clone());
                    }
                    return networkResponse;
                } catch (e) {
                    return cachedResponse || new Response('', { status: 408, statusText: 'Request Timeout' });
                }
            })
        );
    }
});
self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
});
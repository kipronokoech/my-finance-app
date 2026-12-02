/* Offline service worker. Built into dist/sw.js by vite.config.ts; do not import. */
const VERSION = '__VERSION__';
const ASSETS = [/* __ASSETS__ */];
const CACHE = `my-wallet-${VERSION}`;

self.addEventListener('install', (event) => {
  // Download the whole app before this version counts as installed. It does not
  // take over until the user accepts the "new version" prompt (see message below).
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('my-wallet-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // Only the app's own files; exchange-rate requests and anything else go to the network.
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      // Every page of this single-page app is the same index.html. ignoreVary: module scripts
      // are requested with an Origin header, and servers often answer "Vary: Origin", which
      // would otherwise stop the cached copy from matching.
      const cached = await cache.match(request.mode === 'navigate' ? './' : request, { ignoreSearch: true, ignoreVary: true });
      if (cached) return cached;
      try {
        return await fetch(request);
      } catch {
        // Offline and not cached: pages get the app shell; files get a real network error,
        // never HTML pretending to be a script.
        return request.mode === 'navigate' ? ((await cache.match('./')) ?? Response.error()) : Response.error();
      }
    })(),
  );
});

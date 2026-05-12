/* Job Hunter — Basic service worker for offline-first PWA
   - Versioned caches
   - App-shell precache
   - Runtime caching with stale-while-revalidate
   - Navigation fallback to offline.html

   Notes: Hosting on GitHub Pages requires the service worker to be at repository root for full-site scope.
*/

const CACHE_PREFIX = 'jobhunter-cache';
const CACHE_VERSION = 'v3';
const CACHE_NAME = `${CACHE_PREFIX}-${CACHE_VERSION}`;

// Files to precache (app shell). Keep relative to site root.
const PRECACHE_URLS = [
  './',
  './index.html',
  './sheet.html',
  './offline.html',
  './manifest.json',
  './logo.png'
  // icons (add when available): './icons/icon-192.png', './icons/icon-512.png'
];

// Optional (best-effort) external resources to seed into cache.
const EXTERNAL_SHOULD_CACHE = [
  'https://cdn.tailwindcss.com',
  'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@400;500;600;700;800;900&display=swap'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        await cache.addAll(PRECACHE_URLS);
      } catch (err) {
        // ignore individual failures
      }
      // Try caching some external assets (best-effort)
      for (const url of EXTERNAL_SHOULD_CACHE) {
        try {
          const res = await fetch(url, { mode: 'no-cors' });
          // no-cors responses are often opaque (ok=false) but still cacheable
          if (res && (res.ok || res.type === 'opaque')) await cache.put(url, res.clone());
        } catch (e) { /* ignore */ }
      }
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.indexOf(CACHE_PREFIX) === 0 && k !== CACHE_NAME).map((k) => caches.delete(k))
      );
      // claim clients so the SW takes control immediately
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Navigation requests -> app shell with offline fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetch(req);
          const cache = await caches.open(CACHE_NAME);
          // update cache in background
          cache.put(req, networkResponse.clone()).catch(() => {});
          return networkResponse;
        } catch (err) {
          // Try cache
          const cache = await caches.open(CACHE_NAME);
          const cached = await cache.match('./sheet.html') || await cache.match('./index.html') || await cache.match('./offline.html');
          return cached || Response.error();
        }
      })()
    );
    return;
  }

  // For other requests: try cache first, then network, and update cache
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(req);
      if (cached) {
        // refresh in background
        event.waitUntil((async () => {
          try {
            const res = await fetch(req);
            if (res && (res.ok || res.type === 'opaque')) await cache.put(req, res.clone());
          } catch (e) { /* ignore */ }
        })());
        return cached;
      }
      try {
        const res = await fetch(req);
        if (res && (res.ok || res.type === 'opaque')) {
          try { await cache.put(req, res.clone()); } catch (_) {}
          return res;
        }
      } catch (e) {
        // fall through
      }
      // final fallback
      const offline = await cache.match('./offline.html');
      return offline || Response.error();
    })()
  );
});

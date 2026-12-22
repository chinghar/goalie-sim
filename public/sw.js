// Offline play: the page is network first (a new version shows on the next online visit), same-origin files are cache
// first (their names carry content hashes). Each build gets its own cache; older ones are deleted when it activates.
const BASE = '__BASE__';
const CACHE = 'goalie-sim-__BUILD_ID__';
// The page and code, fetched at install: the first visit loads them before this worker exists.
const PRECACHE = __PRECACHE__;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

// A failed cache write (full storage) must never fail a request the network answered.
const keep = (cache, key, res) => { cache.put(key, res).catch(() => {}); };

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('goalie-sim-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await fetch(req);
        if (res.ok) keep(cache, BASE, res.clone());
        return res;
      } catch {
        return (await cache.match(BASE)) ?? Response.error();
      }
    })());
    return;
  }
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Precached files were fetched without the Origin header module scripts send: ignore Vary so they match.
    const hit = await cache.match(req, { ignoreVary: true });
    if (hit) return hit;
    const res = await fetch(req);
    if (res.status === 200) keep(cache, req, res.clone());
    return res;
  })());
});

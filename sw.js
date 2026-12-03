// Slice service worker: keeps map tiles, Earth images and libraries on the phone.
const TILES = 'slice-tiles-v1';
const STATIC = 'slice-static-v1';
const TILE_HOSTS = ['server.arcgisonline.com', 'tiles.maps.eox.at', 'gibs.earthdata.nasa.gov'];
const STATIC_HOSTS = ['cdn.jsdelivr.net', 'unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

async function cacheFirst(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (TILE_HOSTS.includes(url.hostname)) { e.respondWith(cacheFirst(req, TILES)); return; }
  if (STATIC_HOSTS.includes(url.hostname)) { e.respondWith(cacheFirst(req, STATIC)); return; }
  if (url.origin === location.origin && url.pathname.includes('/assets/')) { e.respondWith(cacheFirst(req, STATIC)); return; }
  // the page itself: always try the network first so updates show up
});

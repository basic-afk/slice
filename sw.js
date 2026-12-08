// Slice service worker: keeps map tiles, Earth images, libraries and the app itself on the phone.
// Tiles for your places live in their own caches ("slice-loc-…", managed by js/tiles.js); other tiles go to a rolling cache.
const TILES = 'slice-tiles-v1';
const STATIC = 'slice-static-v2';
const APP = 'slice-app-v1';
const TILE_HOSTS = ['server.arcgisonline.com', 'tiles.maps.eox.at', 'gibs.earthdata.nasa.gov'];
const STATIC_HOSTS = ['cdn.jsdelivr.net', 'unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const MAX_ROLLING = 1500;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k === 'slice-static-v1') await caches.delete(k);
  await self.clients.claim();
})()));

let trimming = false;
async function trim() {
  if (trimming) return; trimming = true;
  try { const c = await caches.open(TILES), ks = await c.keys(); for (let i = 0; i < ks.length - MAX_ROLLING; i++) await c.delete(ks[i]); } catch (e) {}
  trimming = false;
}
async function tile(req) {
  const hit = await caches.match(req.url, { ignoreVary: true });   // searches every cache, incl. your saved places
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) { const c = await caches.open(TILES); c.put(req.url, res.clone()); if (Math.random() < .05) trim(); }
  return res;
}
async function cacheFirst(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}
async function networkFirst(req) {
  const cache = await caches.open(APP);
  try { const res = await fetch(req, { cache: 'no-cache' }); if (res.ok) cache.put(req, res.clone()); return res; }   // always ask GitHub for the newest version (it otherwise serves a 10-min-old copy)
  catch (e) { const hit = await cache.match(req, { ignoreSearch: true }); if (hit) return hit; throw e; }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (TILE_HOSTS.includes(url.hostname)) { e.respondWith(tile(req)); return; }
  if (STATIC_HOSTS.includes(url.hostname)) { e.respondWith(cacheFirst(req, STATIC)); return; }
  if (url.origin === location.origin && url.pathname.includes('/assets/')) { e.respondWith(cacheFirst(req, STATIC)); return; }
  // the app's own files: network first so updates show up, cached copy when offline
  if (url.origin === location.origin && url.pathname.startsWith('/slice/') && !url.pathname.endsWith('.json')) e.respondWith(networkFirst(req));
});

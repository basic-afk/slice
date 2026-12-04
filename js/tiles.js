// Map tile cache per location. Each place gets its own Cache Storage bucket ("slice-loc-<id>").
// Rules:
//  • Leuven is permanent and never deleted.
//  • A new place opened on one day only, and the next app open is more than 5 km away → deleted (e.g. a bus stop).
//  • A place opened again on a later day becomes "regular": it is kept while you keep coming back, and
//    deleted 3 days after the last open there (every open resets the 3 days).
//  • Extra (Claude's tweak): a one-day place is still kept if the next open is within 5 km, and any place you
//    opened 3+ times on its first day (a hotel, a friend's house) is treated as "regular" straight away.
const KM = (a, b) => { const R = 6371, d2r = Math.PI / 180, dLat = (b.lat - a.lat) * d2r, dLng = (b.lng - a.lng) * d2r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * d2r) * Math.cos(b.lat * d2r) * Math.sin(dLng / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
const LEUVEN = { id: 'leuven', name: 'Leuven', lat: 50.8798, lng: 4.7005, permanent: true };
const KEY = 'slice.locs', DAY = 864e5;
const dayOf = t => new Date(t).toDateString();

export function list() { let l = []; try { l = JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) {} if (!l.find(x => x.id === 'leuven')) l.unshift({ ...LEUVEN, days: [], opens: 0, done: false }); return l; }
const store = l => { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch (e) {} };

const ESRI = (z, y, x) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
const S2 = (z, y, x) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/${z}/${y}/${x}.jpg`;
function tileXY(lng, lat, z) { const n = 2 ** z, r = lat * Math.PI / 180; return [Math.floor((lng + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n)]; }
function urlsFor(p, radiusKm) {
  const out = [];
  for (let z = 3; z <= 17; z++) {
    const [cx, cy] = tileXY(p.lng, p.lat, z), n = 2 ** z, tileKm = 40075 * Math.cos(p.lat * Math.PI / 180) / n;
    const rx = Math.max(2, Math.ceil(radiusKm / tileKm)), ry = rx + 2;          // a bit taller: the map is taller than the screen
    for (let dy = -ry; dy <= ry + 3; dy++) for (let dx = -rx; dx <= rx; dx++) { const x = (cx + dx + n) % n, y = cy + dy; if (y < 0 || y >= n) continue;
      out.push(ESRI(z, y, x)); if (z <= 13) out.push(S2(z, y, x)); }
  }
  return out;
}
let busy = false;
async function download(loc, onProgress) {
  if (!('caches' in self)) return;
  const cache = await caches.open('slice-loc-' + loc.id), urls = urlsFor(loc, loc.permanent ? 3 : 1.5);
  let i = 0, ok = 0;
  const worker = async () => { while (i < urls.length) { const u = urls[i++];
    try { if (await cache.match(u)) { ok++; continue; } const r = await fetch(u, { mode: 'cors' }); if (r.ok) { await cache.put(u, r); ok++; } } catch (e) {}
    if (onProgress && i % 40 === 0) onProgress(i / urls.length); } };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return ok;
}

// Called once per app open with the best known position.
export async function visit(p) {
  if (busy) return; busy = true;
  try {
    const l = list(), now = Date.now(), today = dayOf(now);
    let here = l.find(x => KM(x, p) < (x.permanent ? 15 : 5));
    // 1) clean-up rules for the other places
    const keep = [];
    for (const x of l) {
      if (x.permanent || x === here) { keep.push(x); continue; }
      const regular = (x.days || []).length >= 2 || x.opens >= 3;
      const gone = regular ? now - x.last > 3 * DAY : KM(x, p) > 5;
      if (gone) { try { await caches.delete('slice-loc-' + x.id); } catch (e) {} } else keep.push(x);
    }
    // 2) record this open
    if (!here) { here = { id: Math.round(p.lat * 1e3) + '_' + Math.round(p.lng * 1e3), name: '', lat: p.lat, lng: p.lng, days: [], opens: 0, done: false }; keep.push(here); }
    here.last = now; here.opens = (here.opens || 0) + 1; here.days = here.days || []; if (!here.days.includes(today)) here.days.push(today); here.days = here.days.slice(-10);
    store(keep);
    // 3) make sure its tiles are on the phone (also Leuven, once)
    for (const x of [here, keep.find(k => k.id === 'leuven')]) {
      if (x && !x.done) { const n = await download(x); x.done = n > 20; x.tiles = n; store(keep); }
    }
  } finally { busy = false; }
}
export function nameHere(name) { const l = list(); const x = l.filter(k => !k.permanent).sort((a, b) => b.last - a.last)[0]; if (x && !x.name) { x.name = name; store(l); } }

export async function usage() {
  const out = []; if (!('caches' in self)) return out;
  for (const x of list()) { let n = 0, bytes = 0; try { const c = await caches.open('slice-loc-' + x.id), ks = await c.keys(); n = ks.length; bytes = n * 22e3; } catch (e) {}
    out.push({ ...x, n, bytes, status: x.permanent ? 'permanent' : ((x.days || []).length >= 2 || x.opens >= 3) ? 'regular · deleted ' + new Date(x.last + 3 * DAY).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'one visit · deleted when you open the app >5 km away' }); }
  return out;
}
export async function clear(all) {
  const l = list(), keep = [];
  for (const x of l) { if (x.permanent && !all) { keep.push(x); continue; } try { await caches.delete('slice-loc-' + x.id); } catch (e) {} if (x.permanent) keep.push({ ...x, done: false }); }
  try { await caches.delete('slice-tiles-v1'); } catch (e) {}
  store(keep);
}

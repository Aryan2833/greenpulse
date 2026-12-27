/* Keeps a copy of the map so it opens with no signal. The network comes first, so a new version shows straight away. */
const NAME = 'greenpulse-1';
const CORE = ['./', 'app.css', 'app.js', 'data/data.js', 'data/sources.js', 'data/gu.js', 'data/satellite.webp', 'vendor/leaflet.js', 'vendor/leaflet.css', 'vendor/anek-latin.woff2'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(NAME).then((c) => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith('greenpulse-') && k !== NAME).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const box = await caches.open(NAME), old = await box.match(e.request, { ignoreSearch: true });
    const fresh = fetch(e.request).then(async (r) => { if (r.ok) await box.put(e.request, r.clone()); return r; });
    e.waitUntil(fresh.catch(() => {}));
    if (!old) return fresh;
    const slow = new Promise((ok) => setTimeout(ok, 4000, old)); // a weak signal counts as none
    return Promise.race([fresh.catch(() => old), slow]);
  })());
});

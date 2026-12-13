/* Service Worker — Bart's Cellar */
const CACHE = 'bartscellar-v16';
const FILES = ['./index.html', './wijndata.js', './manifest.json',
  './icon-180-zegel.png', './icon-192-zegel.png', './icon-512-zegel.png', './merk-120.png',
  './fonts/pinyon-script.woff2', './fonts/cormorant.woff2', './fonts/cormorant-italic.woff2',
  './fonts/eb-garamond.woff2', './fonts/eb-garamond-italic.woff',
  './fonts/tenor-sans.woff2', './fonts/inter.woff2'];

self.addEventListener('install', e => {
  // Altijd vers van de server, niet uit de browsercache
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
  ));
  self.clients.claim();
});

// Eerst uit de cache, zodat de app ook in de kelder zonder bereik meteen opent.
// Op de achtergrond halen we de nieuwste versie op voor de volgende keer.
// Een nieuwe release (hoger CACHE-nummer) laadt de app één keer opnieuw (zie init in index.html).
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || url.pathname.includes('/api/')) return; // online kopie: nooit uit de cache
  if (url.pathname.endsWith('/manifest.json') && url.search) return;           // manifest bij een uitnodiging
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const navigatie = e.request.mode === 'navigate';
    const bewaard = await cache.match(e.request, { ignoreSearch: true })
      || (navigatie ? await cache.match('./index.html') : undefined);
    const netwerk = fetch(e.request).then(r => {
      if (r.ok && r.type === 'basic') cache.put(e.request, r.clone());
      return r;
    });
    if (bewaard) { e.waitUntil(netwerk.catch(() => {})); return bewaard; }
    try { return await netwerk; }
    catch (err) { return (await cache.match('./index.html')) || Response.error(); }
  })());
});

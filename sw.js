/* Service Worker — Bart's Cellar */
const CACHE = 'bartscellar-v7';
const FILES = ['./index.html', './wijndata.js', './manifest.json',
  './apple-touch-icon-v2.png', './icon-192.png', './icon-512.png',
  './fonts/pinyon-script.woff2', './fonts/cormorant.woff2', './fonts/cormorant-italic.woff2',
  './fonts/eb-garamond.woff2', './fonts/eb-garamond-italic.woff'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
  ));
  self.clients.claim();
});

// Netwerk eerst (zodat updates direct binnenkomen), cache als offline
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).pathname.includes('/api/')) return; // online kopie: nooit uit de cache
  e.respondWith(
    fetch(e.request)
      .then(r => {
        const kopie = r.clone();
        caches.open(CACHE).then(c => c.put(e.request, kopie));
        return r;
      })
      .catch(() => caches.match(e.request).then(r => r || caches.match('./index.html')))
  );
});

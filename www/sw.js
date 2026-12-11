// Offline support for the hosted PWA: network first, cached copy when offline.
const CACHE = 'kouprey-v1';
const FILES = ['./', 'index.html', 'css/app.css', 'js/engine.js', 'js/app.js', 'js/vendor/qrcode.js', 'fonts/khmer-400.woff2', 'fonts/khmer-700.woff2', 'manifest.json'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => Promise.all(['icon.png', 'small-icon.png'].map(f => caches.open(CACHE).then(c => c.add(f)).catch(() => {})))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('kouprey-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});

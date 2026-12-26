// Keeps the app working without internet. Always tries for the newest version first.
const CACHE = 'bachata';
const FILES = ['./', 'style.css', 'app.js', 'music.js', 'history.js', 'manifest.webmanifest', 'img/dancers.webp', 'img/app-icon-180.png', 'img/app-icon-512.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;   // never store a sign-in address
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(key, copy))); }
    return r;
  }).catch(() => caches.match(key)));
});

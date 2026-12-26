// Keeps the app working without internet, and on bad wifi.
// The newest version is always tried first, but only for two seconds: after that the saved copy is used
// and the new one is fetched in the background, ready for next time.
const CACHE = 'bachata', PATIENCE = 2000;
const FILES = ['./', 'style.css', 'app.js', 'music.js', 'history.js', 'manifest.webmanifest', 'img/dancers.webp', 'img/app-icon-180.png', 'img/app-icon-512.png'];
const KEEP = new Set(FILES.map(f => new URL(f, location).href));
let slowUntil = 0;

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  for (const k of await c.keys()) if (!KEEP.has(k.url)) await c.delete(k);     // files older versions used
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;                // never store a sign-in address
  const fresh = fetch(e.request, { cache: 'no-cache' }).then(async r => {
    if (r.ok) await (await caches.open(CACHE)).put(key, r.clone());
    return r;
  });
  e.waitUntil(fresh.catch(() => {}));
  e.respondWith((async () => {
    const wait = Date.now() < slowUntil ? 0 : PATIENCE;
    const r = await Promise.race([fresh.catch(() => null), new Promise(done => setTimeout(done, wait, 'slow'))]);
    if (r?.ok) return r;
    if (r === 'slow') slowUntil = Date.now() + 30000;                          // use saved copies for the rest of this start
    return await caches.match(key) || fresh;
  })());
});

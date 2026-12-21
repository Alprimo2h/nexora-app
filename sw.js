// Service worker بسيط عشان المتصفح يقبل يثبّت التطبيق، وبيخلي الغلاف يفتح بسرعة
const CACHE = 'nexora-shell-v2';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;            // الأبلكيشن نفسه (جوجل) دايماً من النت
  e.respondWith(fetch(e.request).then(r => {             // الغلاف: النت الأول، ولو مفيش نت من الكاش
    const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r;
  }).catch(() => caches.match(e.request)));
});

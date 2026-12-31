// Показывает экран «нет интернета», если страницу не удалось загрузить
const CACHE = 'mk-offline-1';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['offline.html', 'icon-192.png']))); self.skipWaiting(); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('offline.html')));
  else if (e.request.url.endsWith('/icon-192.png')) e.respondWith(fetch(e.request).catch(() => caches.match('icon-192.png')));
});

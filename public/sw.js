// Offline support when hosted: network first, last good copy when offline.
const C = 'plate-9fe5027de6';
const LIST = ["./","./css/app.css","./css/base.css","./fonts/plex-400.woff2","./fonts/plex-500.woff2","./fonts/plex-600.woff2","./icons/icon-192.png","./icons/icon-512.png","./index.html","./js/app.js","./js/c-BFWAQVX3.js","./js/c-ROU7LC5E.js","./js/c-XG2WODX2.js","./js/worker.js","./manifest.webmanifest"];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(LIST)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(C).then(c => c.put(e.request, k)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./index.html'))));
});

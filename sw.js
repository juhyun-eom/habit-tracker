// Service worker: makes the app open with no network.
// Strategy: answer from the cache at once, refresh the cache in the background,
// so a new version shows up the second time the app is opened after a deploy.
const CACHE = 'habits-v9'; // bump to throw away old cached files
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.webmanifest',
  './fonts/dm-sans-latin-wght-normal.woff2',
  './fonts/short-stack-latin-400-normal.woff2',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS.map(url => new Request(url, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(
    caches.open(CACHE).then(async cache => {
      const cached = await cache.match(request, { ignoreSearch: true });
      const fresh = fetch(request, { cache: 'no-cache' }) // always ask the server, never a stale browser copy
        .then(response => { if (response.ok) cache.put(request, response.clone()); return response; })
        .catch(() => cached || cache.match('./index.html'));
      return cached || fresh;
    }));
});

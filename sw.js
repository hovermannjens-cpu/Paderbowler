// PaderBowler v5 - Service Worker für SPA PWA Offline & Installation
const CACHE_NAME = 'paderbowler-stats-v55';
const ASSETS = [
  './index.html',
  './v5-styles.css',
  './v5-app.js',
  './v5-training.js',
  './v5-liga.js',
  './shared-stats.js',
  './manifest.json',
  './app-logo.png',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png',
  './favicon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return cache.addAll(ASSETS).catch(err => console.log('PWA v5 cache prefetch note:', err));
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => {
      return Promise.all(
        keys.filter(k => k.startsWith('paderbowler-stats-v5') && k !== CACHE_NAME).map(k => caches.delete(k))
      );
    })
  );
  self.clients.claim();
});

// Network-First Strategie: Neueste Version laden wenn online, Cache als Fallback offline
self.addEventListener('fetch', event => {
  if (!event.request.url.startsWith(self.location.origin)) {
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then(response => {
        if (response && response.status === 200) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});

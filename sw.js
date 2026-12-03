// Paderbowler Stats 2.0 - Service Worker für PWA Offline & Installation
const CACHE_NAME = 'paderbowler-stats-v48';
const ASSETS = [
  './index.html',
  './training.html',
  './matchday-input.html',
  './dashboard-charts.html',
  './awards-rankings.html',
  './pdf-report.html',
  './shared-stats.js',
  './manifest.json',
  './app-logo.png',
  './intro-video.mov',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png',
  './favicon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return cache.addAll(ASSETS).catch(err => console.log('PWA cache prefetch note:', err));
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => {
      return Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
      );
    })
  );
  self.clients.claim();
});

// Network-First Strategie: Immer die neueste Version von GitHub laden wenn online, Fallback auf Cache wenn offline
self.addEventListener('fetch', event => {
  // Externe Requests (Firebase, Google Fonts, CDNs) sowie Range-Requests (z.B. iOS Video) nicht abfangen
  if (!event.request.url.startsWith(self.location.origin) || event.request.headers.get('range')) {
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

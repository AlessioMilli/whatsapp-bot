const CACHE_NAME = 'wa-bot-panel-v1';
const STATIC_ASSETS = [
  '/manifest.webmanifest',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Non mettere mai in cache le API live del bot (stato, QR, gruppi, riavvio)
  if (url.pathname.startsWith('/api/')) return;

  // Network-first per le pagine HTML così stato e QR restano sempre aggiornati
  if (request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/panel' || url.pathname === '/qr') {
    event.respondWith(
      fetch(request).catch(() => caches.match(request))
    );
    return;
  }

  // Cache-first per icone e manifest
  event.respondWith(
    caches.match(request).then((cached) => cached || fetch(request))
  );
});

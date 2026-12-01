self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  // Mantém as requisições passando direto para a rede (ideal para chat em tempo real)
  event.respondWith(fetch(event.request));
});
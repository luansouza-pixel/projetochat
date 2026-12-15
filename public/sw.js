// Service worker do FutureChat.
// - Permite instalar o painel como aplicativo pelo navegador (PWA).
// - Páginas: sempre busca na rede (dados em tempo real); se estiver sem conexão, mostra /offline.html.
// - APIs nunca passam por cache.
const CACHE = 'futurechat-v2';
const ARQUIVOS_OFFLINE = ['/offline.html', '/icons/icone-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ARQUIVOS_OFFLINE)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.mode !== 'navigate') return; // o navegador trata normalmente
  event.respondWith(fetch(request).catch(() => caches.match('/offline.html')));
});

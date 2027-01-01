const VERSION = 'mar-de-calaveras-shell-v5';
const SHELL_PATHS = [
  './',
  './index.html',
  './engine.js',
  './game.js',
  './pbr-textures.js',
  './manifest.webmanifest',
  './assets/app-icon.svg'
];
const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
const scopeUrl = self.registration.scope;
const absolute = path => new URL(path, scopeUrl).href;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    for (const path of SHELL_PATHS) {
      try { await cache.add(absolute(path)); } catch (error) { console.warn('No se pudo precargar', path, error); }
    }
    // Three.js se guarda tras la primera visita para permitir abrir la app sin conexión.
    try { await cache.add(new Request(THREE_URL, { mode: 'cors' })); } catch (error) { console.warn('Three.js quedará disponible tras conectarse', error); }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('mar-de-calaveras-') && name !== VERSION).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      if (request.mode === 'navigate') {
        try {
          const response = await fetch(request);
          if (response.ok) cache.put(request, response.clone());
          return response;
        } catch {
          return (await cache.match(absolute('./index.html'))) || Response.error();
        }
      }
      const cached = await cache.match(request);
      const network = fetch(request).then(response => {
        if (response.ok) cache.put(request, response.clone());
        return response;
      }).catch(() => cached);
      return cached || network;
    })());
    return;
  }

  if (url.hostname === 'cdn.jsdelivr.net') {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok && response.type !== 'opaque') await cache.put(request, response.clone());
      return response;
    })());
  }
});
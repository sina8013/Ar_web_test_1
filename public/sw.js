const CACHE = 'ar-studio-shell-v4';
const CORE = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png'];

const cacheShell = async () => {
  const cache = await caches.open(CACHE);
  const pages = await Promise.all(CORE.map(async (url) => {
    try { const response = await fetch(url, { cache: 'no-cache' }); if (response.ok) await cache.put(url, response.clone()); return url.endsWith('.html') || url === '/' ? response.text() : ''; }
    catch { return ''; }
  }));
  const assets = [...new Set(pages.flatMap((html) => [...html.matchAll(/(?:src|href)="(\/assets\/[^"?]+)["?]/g)].map((match) => match[1])))];
  await Promise.all(assets.map(async (url) => { try { const response = await fetch(url); if (response.ok) await cache.put(url, response); } catch { /* retried at runtime */ } }));
};

self.addEventListener('install', (event) => { event.waitUntil(cacheShell().then(() => self.skipWaiting())); });
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/managed-targets/') || url.pathname.startsWith('/managed-collections/') || url.pathname.startsWith('/general-media/')) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).then((response) => { const copy = response.clone(); caches.open(CACHE).then((cache) => cache.put(event.request, copy)); return response; }).catch(() => caches.match(event.request).then((cached) => cached || caches.match('/'))));
    return;
  }
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(caches.match(event.request).then((cached) => cached || fetch(event.request).then((response) => { if (response.ok) caches.open(CACHE).then((cache) => cache.put(event.request, response.clone())); return response; })));
  }
});

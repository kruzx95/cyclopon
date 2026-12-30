const CACHE_NAME = 'cyclopon-v288';

const SHELL_ASSETS = [
  '/index.html',
  '/manifest.json',
  '/icons/cyclopon-mark.svg',
  '/icons/app-icon-192.png',
  '/icons/app-icon-512.png',
  '/icons/apple-touch-icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.allSettled(SHELL_ASSETS.map(url => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/winata/sos';
  const destination = new URL(targetUrl, self.location.origin).href;

  event.waitUntil((async () => {
    const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windowClients) {
      try {
        const clientUrl = new URL(client.url);
        if (clientUrl.pathname.startsWith('/winata')) {
          if ('navigate' in client && client.url !== destination) {
            await client.navigate(destination);
          }
          await client.focus();
          return;
        }
      } catch {}
    }
    await self.clients.openWindow(destination);
  })());
});

function cacheResponse(request, response) {
  if (!response || !response.ok) return Promise.resolve(response);
  const clone = response.clone();
  return caches.open(CACHE_NAME)
    .then(cache => cache.put(request, clone))
    .catch(() => {})
    .then(() => response);
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(request).catch(() =>
        new Response(JSON.stringify({ error: 'Server tidak terjangkau (Offline). Pastikan server backend sedang aktif (npm run dev).' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        })
      )
    );
    return;
  }

  if (url.pathname.startsWith('/gpx/')) {
    event.respondWith(
      fetch(request)
        .then(res => res.ok
          ? cacheResponse(request, res)
          : caches.open(CACHE_NAME).then(c => c.delete(request)).catch(() => {}).then(() => res))
        .catch(() => caches.match(request))
    );
    return;
  }

  if (url.pathname.startsWith('/uploads/')) {
    event.respondWith(
      fetch(request)
        .then(res => cacheResponse(request, res))
        .catch(() => caches.match(request))
    );
    return;
  }

  const isVersionedAsset = /\.(js|css)$/i.test(url.pathname) && url.searchParams.has('v');
  if (isVersionedAsset) {
    event.respondWith(
      caches.match(request).then(cached => {
        if (cached) return cached;
        return fetch(request).then(res => cacheResponse(request, res));
      })
    );
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(res => cacheResponse(request, res))
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  if (/\.(js|css|html|json|svg|png|jpg|jpeg|webp|ico|woff2?)$/i.test(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then(res => cacheResponse(request, res))
        .catch(() => caches.match(request))
    );
  }
});

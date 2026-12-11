const CACHE_NAME = 'beerdex-pwa-v22';
const NAVIGATE_TIMEOUT_MS = 3500;
const PRECACHE_URLS = [
  '/',
  '/register-sw.js',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

function sanitizeNotificationUrl(rawUrl) {
  if (typeof rawUrl === 'string' && rawUrl.startsWith('/') && !rawUrl.startsWith('//')) {
    return rawUrl;
  }
  return '/menu';
}

function buildOfflineFallbackResponse() {
  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>BeerDex — Sin conexión</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0C0908; color: #FAF4EC; font-family: system-ui, -apple-system, sans-serif; padding: 24px; text-align: center; }
    .card { max-width: 360px; background: #191310; border: 1px solid rgba(246,196,83,0.35); border-radius: 18px; padding: 24px; }
    h1 { font-size: 20px; margin: 0 0 10px; color: #FFD066; }
    p { font-size: 14px; line-height: 1.5; color: #D7CCC0; margin: 0 0 18px; }
    .btn { display: inline-block; text-decoration: none; background: #ECA12A; color: #0C0908; border: 0; border-radius: 12px; padding: 12px 18px; font-weight: 800; font-size: 14px; cursor: pointer; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Sin conexión con BeerDex</h1>
    <p>No hemos podido conectar con el servidor. Comprueba tu red e inténtalo de nuevo.</p>
    <a class="btn" href="">Reintentar</a>
  </div>
</body>
</html>`;
  return new Response(html, {
    status: 503,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
    },
  });
}

async function fetchNavigationWithTimeout(request) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NAVIGATE_TIMEOUT_MS);
  try {
    const res = await fetch(request, { signal: controller.signal });
    if (res && res.ok) {
      const clone = res.clone();
      caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
    }
    return res;
  } catch {
    const cached = (await caches.match(request)) || (await caches.match('/'));
    return cached || buildOfflineFallbackResponse();
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/uploads/') ||
    url.pathname.startsWith('/media/')
  ) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(fetchNavigationWithTimeout(request));
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request)
          .then((res) => {
            if (res && res.ok) {
              const clone = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
            }
            return res;
          })
          .catch(() => cached || Response.error());
      })
    );
    return;
  }

  if (
    url.pathname.startsWith('/_expo/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/manifest.json' ||
    url.pathname === '/register-sw.js'
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const fetchPromise = fetch(request)
          .then((res) => {
            if (res && res.ok) {
              const clone = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
            }
            return res;
          })
          .catch(() => cached || Response.error());
        return cached || fetchPromise;
      })
    );
  }
});

self.addEventListener('push', (event) => {
  let data = {
    title: 'BeerDex',
    body: 'Tienes una nueva notificación.',
    url: '/menu',
    tag: 'beerdex-push',
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        data = { ...data, ...parsed };
      }
    }
  } catch {
    const rawText = event.data ? event.data.text() : '';
    if (rawText) data.body = rawText;
  }

  event.waitUntil(
    self.registration.showNotification(data.title || 'BeerDex', {
      body: data.body || 'Tienes una nueva notificación.',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: data.tag || 'beerdex-push',
      data: { url: sanitizeNotificationUrl(data.url) },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = sanitizeNotificationUrl(
    event.notification && event.notification.data && event.notification.data.url
  );

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          if ('navigate' in client) {
            return client.navigate(targetUrl);
          }
          return client;
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

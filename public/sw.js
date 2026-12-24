const SHELL_CACHE = 'droiddrop-shell-v2';
const FONT_CACHE = 'droiddrop-fonts-v2';
const RUNTIME_CACHE = 'droiddrop-runtime-v2';
const ACTIVE_CACHES = [SHELL_CACHE, FONT_CACHE, RUNTIME_CACHE];

const CORE_SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
];

function isDevModulePath(pathname) {
  return (
    pathname.startsWith('/@') ||
    pathname.startsWith('/src/') ||
    pathname.startsWith('/node_modules/')
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await Promise.allSettled(
        CORE_SHELL_ASSETS.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined)
        )
      );

      // Eagerly precache every built bundle when /sw-assets.json is available (production build)
      try {
        const res = await fetch('/sw-assets.json', { cache: 'no-store' });
        if (res.ok) {
          const list = await res.json();
          if (Array.isArray(list)) {
            await Promise.allSettled(
              list
                .filter((p) => typeof p === 'string' && p.startsWith('/'))
                .map((p) => cache.add(p).catch(() => undefined))
            );
          }
        }
      } catch {
        // Not present in dev mode or offline install; runtime caching covers visits
      }

      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => !ACTIVE_CACHES.includes(key))
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept WebSocket signaling or API health checks
  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/api/') || url.pathname === '/ws') {
      return;
    }
    if (isDevModulePath(url.pathname)) {
      return;
    }
  }

  // Runtime cache Google Fonts stylesheets and font binaries for crisp offline typography
  if (
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com'
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(FONT_CACHE);
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (response.ok || response.type === 'opaque') {
            cache.put(request, response.clone()).catch(() => undefined);
          }
          return response;
        } catch {
          return cached || new Response('', { status: 504 });
        }
      })()
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Navigation requests: network-first with instant offline cached app shell fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        try {
          const networkResponse = await fetch(request);
          if (networkResponse.ok) {
            cache.put('/index.html', networkResponse.clone()).catch(() => undefined);
          }
          return networkResponse;
        } catch {
          const cachedShell =
            (await cache.match('/index.html')) ||
            (await cache.match('/')) ||
            (await caches.match('/index.html'));
          return cachedShell || new Response('DroidDrop is offline.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
        }
      })()
    );
    return;
  }

  // Static app assets (JS/CSS/icons/manifest): cache-first with background update
  event.respondWith(
    (async () => {
      const shellMatch = await caches.match(request);
      if (shellMatch) {
        return shellMatch;
      }

      try {
        const networkResponse = await fetch(request);
        if (networkResponse.ok && networkResponse.type === 'basic') {
          const runtime = await caches.open(RUNTIME_CACHE);
          runtime.put(request, networkResponse.clone()).catch(() => undefined);
        }
        return networkResponse;
      } catch {
        return (await caches.match(request)) || new Response('', { status: 504 });
      }
    })()
  );
});

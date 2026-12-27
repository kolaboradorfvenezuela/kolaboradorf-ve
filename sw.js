// Kolaboradorf VE — cachea únicamente el shell de la aplicación privada; la landing pública siempre se sirve desde la red.
const CACHE = 'kolaboradorf-app-shell-v6';
const OLD_CACHES = ['kolaboradorf-shell-v5', 'kolaboradorf-shell-v4', 'kolaboradorf-shell-v3', 'kolaboradorf-shell-v2', 'kolaboradorf-shell-v1'];
const TIMEOUT_MS = 6000;
const APP_SHELL = './app.html';

const EXTERNAL_STATIC = [
  'https://cdn.tailwindcss.com/',
  'https://www.gstatic.com/firebasejs/9.22.2/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/9.22.2/firebase-auth-compat.js',
  'https://www.gstatic.com/firebasejs/9.22.2/firebase-firestore-compat.js',
  'https://www.gstatic.com/firebasejs/9.22.2/firebase-messaging-compat.js',
  'https://cdn.jsdelivr.net/npm/@emailjs/browser@3/dist/email.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js'
];

function withTimeout(request) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  return fetch(request, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

async function cacheStaticExternal(url) {
  try {
    const request = new Request(url, { mode: 'no-cors', credentials: 'omit' });
    const response = await withTimeout(request);
    if (response && (response.ok || response.type === 'opaque')) {
      const cache = await caches.open(CACHE);
      await cache.put(url, response.clone());
    }
  } catch (error) {}
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      const shellResponse = await withTimeout(new Request(APP_SHELL, { cache: 'reload' }));
      if (!shellResponse || !shellResponse.ok) throw new Error('No se pudo guardar el shell de la aplicación.');
      await cache.put(APP_SHELL, shellResponse.clone());
    } catch (error) {
      let priorShell = null;
      for (const name of OLD_CACHES) {
        const old = await caches.open(name);
        priorShell = await old.match('./') || await old.match(APP_SHELL);
        if (priorShell) break;
      }
      if (!priorShell) {
        await caches.delete(CACHE);
        throw error;
      }
      await cache.put(APP_SHELL, priorShell);
    }

    const localAssets = ['./manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png'];
    await Promise.allSettled(localAssets.map(async path => {
      try {
        const response = await withTimeout(new Request(path));
        if (response && response.ok) await cache.put(path, response.clone());
      } catch (error) {}
    }));
    await Promise.allSettled(EXTERNAL_STATIC.map(cacheStaticExternal));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const shell = await cache.match(APP_SHELL);
    if (shell) {
      const names = await caches.keys();
      await Promise.all(names.filter(name => name.startsWith('kolaboradorf-') && name !== CACHE).map(name => caches.delete(name)));
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (request.mode === 'navigate' && url.origin === self.location.origin) {
    // La landing y cualquier otra ruta pública nunca reciben el shell privado de la aplicación.
    if (!url.pathname.endsWith('/app.html')) return;
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await withTimeout(request);
        if (response && response.ok) {
          await cache.put(APP_SHELL, response.clone());
          return response;
        }
      } catch (error) {}
      const saved = await cache.match(APP_SHELL);
      if (saved) return saved;
      return new Response('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kolaboradorf VE</title><body style="margin:0;background:#030712;color:#fff;font:16px Arial;padding:32px"><h2>Kolaboradorf VE</h2><p>No se pudo cargar la aplicación sin conexión. Conéctate a internet y vuelve a intentarlo.</p><button onclick="location.reload()">Reintentar</button></body></html>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8'}});
    })());
    return;
  }

  const externalAllowed = EXTERNAL_STATIC.includes(url.href);
  const sameOriginStatic = url.origin === self.location.origin &&
    !url.pathname.includes('/firebase-messaging/') &&
    !url.pathname.includes('/api/') &&
    /\.(?:js|css|svg|png|webp|ico|woff2?|ttf|webmanifest)$/i.test(url.pathname) &&
    !/firebase-messaging-sw\.js$/i.test(url.pathname);
  if (!externalAllowed && !sameOriginStatic) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request) || await cache.match(url.href);
    if (cached) {
      fetch(request).then(response => {
        if (response && (response.ok || response.type === 'opaque')) cache.put(request, response.clone()).catch(() => {});
      }).catch(() => {});
      return cached;
    }
    try {
      const response = await withTimeout(request);
      if (response && (response.ok || response.type === 'opaque')) cache.put(request, response.clone()).catch(() => {});
      return response;
    } catch (error) {
      return new Response('', { status: 504, statusText: 'Recurso estático no disponible sin conexión' });
    }
  })());
});

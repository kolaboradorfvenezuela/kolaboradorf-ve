// Kolaboradorf VE — caché segura con respaldo si la red tarda o no responde.
const CACHE = 'kolaboradorf-shell-v3';
const PREVIOUS_CACHES = ['kolaboradorf-shell-v2', 'kolaboradorf-shell-v1'];
const NETWORK_TIMEOUT = 5000;

function timedFetch(request) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NETWORK_TIMEOUT);
  return fetch(request, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    let shell = null;

    try {
      const response = await timedFetch(new Request('./', { cache: 'reload' }));
      if (!response || !response.ok) throw new Error('No se pudo actualizar la pantalla principal');
      shell = response.clone();
      await cache.put('./', shell);
    } catch (error) {
      // Si la red falla durante la actualización, conserva una copia anterior válida.
      for (const previousName of PREVIOUS_CACHES) {
        const previous = await caches.open(previousName);
        const saved = await previous.match('./');
        if (saved) {
          await cache.put('./', saved);
          shell = saved;
          break;
        }
      }
      if (!shell) {
        await caches.delete(CACHE);
        throw error;
      }
    }

    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const current = await caches.open(CACHE);
    const shell = await current.match('./');

    // Nunca borrar la versión anterior si la nueva no tiene el HTML principal.
    if (shell) {
      const names = await caches.keys();
      await Promise.all(names
        .filter(name => name.startsWith('kolaboradorf-shell-') && name !== CACHE)
        .map(name => caches.delete(name)));
    }

    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await timedFetch(request);
        if (response && response.ok) {
          await cache.put('./', response.clone());
          return response;
        }
      } catch (error) {
        // La navegación continúa con la última pantalla guardada.
      }

      const saved = await cache.match('./') || await caches.match('./');
      if (saved) return saved;

      return new Response(
        '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kolaboradorf VE</title><body style="margin:0;background:#030712;color:#fff;font:16px Arial;padding:32px"><h2>Kolaboradorf VE</h2><p>No se pudo conectar para cargar la aplicación. Comprueba tu conexión y vuelve a intentarlo.</p><button onclick="location.reload()">Reintentar</button></body></html>',
        { headers: { 'Content-Type': 'text/html; charset=utf-8' }, status: 503 }
      );
    })());
    return;
  }

  event.respondWith((async () => {
    try {
      const response = await timedFetch(request);
      if (response && response.ok) {
        const cache = await caches.open(CACHE);
        cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    } catch (error) {
      const saved = await caches.match(request);
      if (saved) return saved;
      throw error;
    }
  })());
});

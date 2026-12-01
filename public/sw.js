/**
 * Service worker de GESPRO.
 *
 * Objetivo: que la app abra aunque no haya red, no que funcione sin ella.
 * Los datos son de un taller con varias personas entrando y saliendo; servir
 * un proyecto cacheado como si fuera el actual seria peor que un error claro.
 * Por eso:
 *
 *  - /api/  : NUNCA se cachea. Son datos vivos y llevan el token de sesion.
 *             Sin red, el fetch falla y la app muestra su propio error.
 *  - index  : red primero, cache de respaldo. Asi un despliegue nuevo se ve
 *             enseguida, y sin red igual abre la ultima version guardada.
 *  - resto  : cache primero y se revalida de fondo (los iconos y el logo no
 *             cambian casi nunca).
 *
 * Storage queda fuera a proposito: sus URLs van firmadas y caducan, cachear
 * una solo guardaria un enlace muerto.
 */
// v4: al cambiar el nombre, el handler de activate borra las caches
// anteriores. Es lo que purga de los telefonos el index.html de 446 KB de
// la version vieja, que si no seguiria sirviendose desde la cache.
const VERSION = 'gespro-v4';
const SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/iconos/icon-192.png',
  '/iconos/icon-512.png',
  '/logo.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSION)
      // addAll falla entero si un archivo falla; se piden de a uno para que
      // un recurso ausente no deje la app sin service worker.
      .then((c) => Promise.allSettled(SHELL.map((u) => c.add(u))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Solo este origen: nada de Storage ni de terceros.
  if (url.origin !== self.location.origin) return;
  // Datos vivos: que pase derecho a la red.
  if (url.pathname.startsWith('/api/')) return;

  // La navegacion va a la red primero para no dejar pegada una version vieja.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((r) => {
          const copia = r.clone();
          caches.open(VERSION).then((c) => c.put('/index.html', copia));
          return r;
        })
        .catch(() => caches.match('/index.html').then((r) => r || Response.error())),
    );
    return;
  }

  e.respondWith(
    caches.match(req).then((cacheada) => {
      const red = fetch(req)
        .then((r) => {
          if (r.ok) {
            const copia = r.clone();
            caches.open(VERSION).then((c) => c.put(req, copia));
          }
          return r;
        })
        .catch(() => cacheada || Response.error());
      return cacheada || red;
    }),
  );
});

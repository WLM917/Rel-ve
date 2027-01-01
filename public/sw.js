// Relève : notifications, et planning consultable sans connexion (le dernier planning ouvert reste affiché).
const VERSION = 'v3';
// Ce qui est gardé pour le mode hors connexion ne sert plus au-delà de 14 jours (un planning aussi vieux n'est plus fiable).
const MAX_AGE = 14 * 864e5;
const PAGES = `releve-pages-${VERSION}`, STATIC = `releve-static-${VERSION}`, DATA = `releve-data-${VERSION}`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  const keep = [PAGES, STATIC, DATA];
  for (const k of await caches.keys()) if (k.startsWith('releve-') && !keep.includes(k)) await caches.delete(k);
  await self.clients.claim();
})()));

// Réseau d'abord ; sans réseau, la dernière réponse gardée.
async function networkFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req);
    if (res.ok && !res.redirected) cache.put(req, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreVary: true });
    const at = hit ? Date.parse(hit.headers.get('date') || '') : NaN;
    if (hit && !(Date.now() - at > MAX_AGE)) return hit;
    if (hit) await cache.delete(req, { ignoreVary: true });
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // L'appli employé et ses fichiers (noms uniques à chaque version : on les garde tels quels).
  if (url.pathname === '/espace' && (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html'))) { e.respondWith(networkFirst(req, PAGES)); return; }
  if (url.pathname.startsWith('/_next/static/')) {
    e.respondWith(caches.open(STATIC).then(async (cache) => {
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    }));
    return;
  }
  // Le planning, l'accueil et les heures de l'employé.
  if (url.pathname === '/api/employee' && ['home', 'week', 'hours'].includes(url.searchParams.get('view') || '')) { e.respondWith(networkFirst(req, DATA)); return; }
});

// À la déconnexion, la page demande d'effacer ce qui était gardé pour le mode hors connexion.
self.addEventListener('message', (e) => {
  if (e.data === 'clear') e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('releve-')) await caches.delete(k); })());
});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Relève', {
    body: d.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: { url: d.url || '/espace' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/espace';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      if ('focus' in c) { c.navigate(url).catch(() => {}); return c.focus(); }
    }
    return self.clients.openWindow(url);
  }));
});

/* GP Vendedores - service worker (modo sin señal) */
const VERSION = 'v1';
const CORE = 'gp-vend-core-' + VERSION;
const RUNTIME = 'gp-vend-runtime-' + VERSION;

const MUST_HAVE = ['./', './index.html'];
const NICE_TO_HAVE = ['./manifest.json', './icon-192.png', './icon-512.png', './icon-maskable-512.png'];
const JSPDF = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
const FONTS_CSS = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600;700;800&display=swap';
const CACHEABLE_HOSTS = ['cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const NETWORK_ONLY_HOSTS = ['docs.google.com', 'wa.me', 'api.whatsapp.com'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const core = await caches.open(CORE);
    await core.addAll(MUST_HAVE.map((u) => new Request(u, { cache: 'reload' })));
    await Promise.all(NICE_TO_HAVE.map((u) => core.add(new Request(u, { cache: 'reload' })).catch(() => {})));

    const rt = await caches.open(RUNTIME);
    await rt.add(new Request(JSPDF, { mode: 'cors' })).catch(() => {});
    try {
      const res = await fetch(FONTS_CSS, { mode: 'cors' });
      const css = await res.clone().text();
      await rt.put(FONTS_CSS, res);
      const re = /\/\*\s*(latin|latin-ext)\s*\*\/\s*@font-face\s*\{[^}]*?url\((https:[^)]+)\)/g;
      const urls = [];
      let m;
      while ((m = re.exec(css))) urls.push(m[2]);
      await Promise.all(urls.map((u) => rt.add(new Request(u, { mode: 'cors' })).catch(() => {})));
    } catch (e) { /* las tipografías son opcionales */ }

    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = [CORE, RUNTIME];
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith('gp-vend-') && !keep.includes(n)).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

// Abrir la app: si hay buena señal, trae la última versión; si no, abre la guardada.
async function handleNavigate(req) {
  const cache = await caches.open(CORE);
  try {
    const res = await withTimeout(fetch(req), 3500);
    if (res && res.ok) cache.put('./index.html', res.clone());
    return res;
  } catch (e) {
    return (await cache.match('./index.html')) || (await cache.match('./')) || Response.error();
  }
}

// Archivos propios: responde al instante con lo guardado y actualiza en segundo plano.
async function staleWhileRevalidate(req) {
  const cache = await caches.open(CORE);
  const cached = await cache.match(req, { ignoreSearch: true });
  const network = fetch(req).then((res) => {
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  }).catch(() => null);
  return cached || (await network) || Response.error();
}

// jsPDF y tipografías: primero lo guardado.
async function cacheFirst(req) {
  const cache = await caches.open(RUNTIME);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
    return res;
  } catch (e) {
    return Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // La hoja de precios y WhatsApp siempre van directo a la red; la app ya sabe qué hacer si no hay señal.
  if (NETWORK_ONLY_HOSTS.includes(url.hostname) || url.hostname.endsWith('googleusercontent.com')) return;

  if (req.mode === 'navigate') {
    event.respondWith(handleNavigate(req));
  } else if (url.origin === self.location.origin) {
    event.respondWith(staleWhileRevalidate(req));
  } else if (CACHEABLE_HOSTS.includes(url.hostname)) {
    event.respondWith(cacheFirst(req));
  }
});

// Hors ligne : l'appli et les textures sont gardées sur le téléphone après la première visite.
const VERSION = 'avantoit-v13';
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll([
    './', 'index.html', 'css/style.css', 'js/main.js', 'js/catalog.js', 'js/catalogue-wb.js', 'js/calc.js', 'js/geom.js',
    'js/render.js', 'js/toit3d.js', 'js/vue3d.js', 'js/echelle.js', 'vendor/three/three.min.js', 'js/store.js', 'js/export.js', 'manifest.webmanifest',
    'img/logo-entete.svg', 'img/avantoit_logo_couleur.svg', 'img/avantoit_icone_couleur.svg',
  ])));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))));
  self.clients.claim();
});
// réseau d'abord (pour recevoir les mises à jour), cache si pas de réseau
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then((r) => {
      if (r.ok) { const copie = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copie)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});

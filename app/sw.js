// Hors ligne : l'appli et les textures sont gardées sur le téléphone après la première visite.
const VERSION = 'avantoit-v21';
// modèles d'image (40 Mo) : gardés d'une version à l'autre, jamais retéléchargés. Si un modèle change, lui donner un autre
// nom de fichier et mettre l'ancien dans PERIMES.
const MODELES = 'avantoit-modeles-1';
const PERIMES = ['modele/profondeur/profondeur_quantized.onnx'];
const lourd = (u) => /\/(modele|vendor\/ort)\//.test(u.pathname);
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll([
    './', 'index.html', 'css/style.css', 'js/main.js', 'js/catalog.js', 'js/catalogue-wb.js', 'js/calc.js', 'js/geom.js',
    'js/render.js', 'js/toit3d.js', 'js/vue3d.js', 'js/echelle.js', 'js/detection.js', 'js/detection-worker.js',
    'js/versants.js', 'js/parties.js', 'js/couleur.js', 'js/lucarnes.js', 'js/bords.js', 'js/egout.js', 'js/liteaux.js', 'js/rives.js', 'js/ombres.js', 'js/pans.js', 'js/tuile-neuve.js', 'js/pinceau.js', 'vendor/three/three.min.js', 'js/store.js', 'js/export.js', 'manifest.webmanifest',
    'img/logo-entete.svg', 'img/avantoit_logo_couleur.svg', 'img/avantoit_icone_couleur.svg',
  ])));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION && k !== MODELES).map((k) => caches.delete(k))))
    .then(() => caches.open(MODELES)).then((c) => Promise.all(PERIMES.map((u) => c.delete(new URL(u, self.location).href)))));
  self.clients.claim();
});
// réseau d'abord (pour recevoir les mises à jour), cache si pas de réseau
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (lourd(url)) {
    e.respondWith(caches.open(MODELES).then(async (c) => {
      const garde = await c.match(e.request, { ignoreSearch: true }); if (garde) return garde;
      const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()).catch(() => {}); return r;
    }));
    return;
  }
  e.respondWith(
    fetch(e.request).then((r) => {
      if (r.ok) { const copie = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copie)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});

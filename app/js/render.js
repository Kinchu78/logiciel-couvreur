// Rendu avant/après dans le navigateur, sans IA générative :
// 1. chaque versant reçoit des tuiles neuves dessinées en relief (tuile-neuve.js), à leur vraie taille, rang par rang,
//    dans la perspective de la photo : il ne reste rien des anciennes tuiles ;
// 2. la lumière du toit d'origine (grands dégradés, versant à l'ombre) est reportée ;
// 3. les zones à garder (lucarnes, cheminées, fenêtres de toit) ne sont pas touchées.

import { transformPan, homographie, inverse, appliquer } from './geom.js';
import { profilTuile, motifTuile, eclairage, poserMotif, poserAretes } from './tuile-neuve.js';
import { detourer } from './bords.js';
import { geometriePose } from './pans.js';
import { objetsDuVersant, coteDesOmbres, ombresDuVersant, poserOmbres } from './ombres.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// Couleur d'un coloris : une seule teinte pour tout le toit (choix de Gabriel), la moyenne de la photo fabricant
const texCache = new Map();
export async function chargerTexture(id, base = 'textures/') {
  if (texCache.has(id)) return texCache.get(id);
  const p = (async () => {
    const meta = await (await fetch(`${base}${id}.json`)).json();
    const img = new Image();
    img.src = `${base}${id}.jpg`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 32; c.height = 32;
    const cx = c.getContext('2d');
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(img, 0, 0, 32, 32);
    const d = cx.getImageData(0, 0, 32, 32).data;
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    const n = d.length / 4;
    // la 3D se sert de la photo elle-même (img, rows, tileW…)
    return { ...meta, img, mode: meta.mode, moyenne: [r / n, g / n, b / n] };
  })();
  texCache.set(id, p);
  try { return await p; } catch (e) { texCache.delete(id); throw e; }
}

// Flou masqué (3 passes de flou boîte ≈ gaussien), sur des tableaux Float32
function flouBoite(src, w, h, r) {
  const tmp = new Float32Array(src.length);
  const dst = new Float32Array(src.length);
  const k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[o + Math.min(Math.max(x, 0), w - 1)];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = acc * k;
      acc += src[o + Math.min(x + r + 1, w - 1)] - src[o + Math.max(x - r, 0)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(Math.max(y, 0), h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = acc * k;
      acc += tmp[Math.min(y + r + 1, h - 1) * w + x] - tmp[Math.max(y - r, 0) * w + x];
    }
  }
  return dst;
}
function flou(src, w, h, sigma) {
  const r = Math.max(1, Math.round(sigma * 0.9));
  return flouBoite(flouBoite(flouBoite(src, w, h, r), w, h, r), w, h, r);
}

function mediane(arr) {
  if (!arr.length) return 1;
  const s = Float32Array.from(arr).sort();
  return s[s.length >> 1];
}

// Petits toits des lucarnes d'un versant en chantier : chaque petit pan a ses rangs parallèles à sa propre corniche,
// avec des arêtiers et une noue, sinon les rangs du grand versant passent tout droit et la lucarne disparaît.
function dessinerLucarnes(plan, profil, alpha, clarte, cote, W, H) {
  const Hm = transformPan(plan, 0), Hinv = Hm && inverse(Hm);
  if (!Hinv) return;
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  for (const l of plan.lucarnes) {
    const [A, D, G] = l.faces[0].coins;
    // échelle prise sur le grand versant à cet endroit (la lucarne est à peine plus près)
    const milieu = [(D[0] + G[0]) / 2, (D[1] + G[1]) / 2];
    const m = appliquer(Hinv, ...milieu), pxX = dist(appliquer(Hm, m[0] + 0.5, m[1]), appliquer(Hm, m[0] - 0.5, m[1])), pxY = dist(appliquer(Hm, m[0], m[1] + 0.5), appliquer(Hm, m[0], m[1] - 0.5));
    const corde = G[1] + (D[1] - G[1]) * (A[0] - G[0]) / (D[0] - G[0]);
    // en croupe, tous les petits pans montent à la même hauteur : même nombre de rangs partout
    const rampant = Math.max(0.4, (corde - A[1]) / pxY);
    const tout = new Uint8Array(W * H);
    for (const f of l.faces) {
      const [S, d, g] = f.coins;
      const pan = { forme: 'triangle', coins: f.coins, rampant, largeurBas: Math.max(0.6, f.cote === 'avant' ? dist(d, g) / pxX : dist(d, g) / pxY) };
      const T = transformPan(pan, 0), Ti = T && inverse(T);
      if (!Ti) continue;
      const garde = new Uint8Array(W * H), xs = f.coins.map((c) => c[0]), ys = f.coins.map((c) => c[1]);
      const cr = (p, q, x, y) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
      for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(H - 1, Math.ceil(Math.max(...ys))); y++) for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(W - 1, Math.ceil(Math.max(...xs))); x++) {
        const i = y * W + x; if (alpha[i] <= 0) continue;
        const u = cr(S, d, x + 0.5, y + 0.5), v = cr(d, g, x + 0.5, y + 0.5), w = cr(g, S, x + 0.5, y + 0.5);
        if ((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0)) { garde[i] = 1; tout[i] = 1; }
      }
      const { vue, soleil } = eclairage(T, pan.largeurBas, rampant, W, H, null, null, cote);
      poserMotif(motifTuile(profil, vue, soleil), Ti, rampant, garde, clarte, W, H);
      // pan de côté : franchement plus clair s'il regarde le soleil, plus sombre sinon ; c'est ce qui détache la lucarne
      const versSoleil = Math.sign((d[0] + g[0]) / 2 - milieu[0]) === cote, k = (f.lumiere || 1) * (f.cote === 'joue' ? (versSoleil ? 1.12 : 0.7) : 0.98);
      for (let i = 0; i < W * H; i++) if (garde[i]) clarte[i] *= k;
    }
    // noues (joint creux avec le grand versant), puis arêtiers
    const aretes = [];
    for (const f of l.faces) if (f.cote === 'joue') aretes.push({ type: 'noue', p: A, q: f.coins[1][1] > f.coins[2][1] ? f.coins[1] : f.coins[2], dp: pxY, dq: pxY });
    for (const [p, q] of l.aretes) aretes.push({ type: 'aretier', p, q, dp: Math.max(pxX, pxY) * 0.75, dq: Math.max(pxX, pxY) * 0.75 });
    poserAretes(aretes.map((a) => ({ ...a, long: dist(a.p, a.q) / a.dp })), tout, clarte, W, H, cote);
  }
}

// Pixels d'un quadrilatère convexe
function remplirQuad(q, W, H, f) {
  const xs = q.map((c) => c[0]), ys = q.map((c) => c[1]);
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(H - 1, Math.max(...ys)); y++) for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(W - 1, Math.max(...xs)); x++) {
    let g = 0, d = 0; for (let a = 0; a < 4; a++) { const b = (a + 1) % 4; if ((xs[b] - xs[a]) * (y + 0.5 - ys[a]) - (ys[b] - ys[a]) * (x + 0.5 - xs[a]) > 0) g++; else d++; }
    if (!g || !d) f(y * W + x);
  }
}

// Pixels couverts par chaque petit pan des lucarnes d'un versant fini (js/lucarnes.js)
function pansDesPetitsToits(geo, alpha, petit, W, H) {
  for (const l of geo.petitsToits) for (const f of l.faces) {
    f.garde = new Uint8Array(W * H); const xs = f.bord.map((c) => c[0]), ys = f.bord.map((c) => c[1]);
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(H - 1, Math.ceil(Math.max(...ys))); y++) for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(W - 1, Math.ceil(Math.max(...xs))); x++) {
      const i = y * W + x; if (alpha[i] <= 0) continue;
      let dedans = false;
      for (let a = 0, b = f.bord.length - 1; a < f.bord.length; b = a++) if ((ys[a] > y + 0.5) !== (ys[b] > y + 0.5) && x + 0.5 < xs[a] + (xs[b] - xs[a]) * (y + 0.5 - ys[a]) / (ys[b] - ys[a])) dedans = !dedans;
      if (dedans) { f.garde[i] = 1; petit[i] = 1; }
    }
  }
}

// Chaque petit pan est posé dans son propre plan, et reçoit plus ou moins de soleil que le grand versant (« recoit »)
function dessinerPetitsToits(geo, profil, partout, clarte, cote, recoit, W, H) {
  for (const l of geo.petitsToits) {
    for (const f of l.faces) {
      const T = homographie([[0, 0], [f.L, 0], [f.L, f.R], [0, f.R]], f.coins), Ti = T && inverse(T); if (!Ti) continue;
      const e = eclairage(T, f.L, f.R, W, H, geo.focale, geo.haut, cote), k = Math.min(1.22, Math.max(0.6, (e.recoit / recoit) ** 1.2));
      poserMotif(motifTuile(profil, e.vue, e.soleil), Ti, f.R, f.garde, clarte, W, H);
      for (let i = 0; i < W * H; i++) if (f.garde[i]) clarte[i] *= k;
      f.garde = null;
    }
    // arêtiers à la mesure du petit toit
    const k = Math.min(0.75, l.faces[l.faces.length - 1].L / 2);
    poserAretes(l.aretes.map((a) => (a.type === 'noue' ? { ...a, dp: a.dp * 0.6, dq: a.dq * 0.6, fonce: 0.4 } : { ...a, dp: a.dp * k, dq: a.dq * k })), partout, clarte, W, H, cote);
  }
}

// Faîtage d'un pan placé à la main (sans versant trouvé sur la photo) : son bord du haut
function faitageSimple(pan, Hm) {
  if (pan.forme === 'triangle' || pan.faitage === false) return [];
  const [p, q, c, d] = pan.coins, l = Math.hypot(q[0] - p[0], q[1] - p[1]), Hi = inverse(Hm); if (!Hi || l < 4) return [];
  const u = appliquer(Hi, ...p), v = appliquer(Hi, ...q), long = Math.hypot(u[0] - v[0], u[1] - v[1]);
  const dens = (x) => { const e = appliquer(Hm, x, 0), f = appliquer(Hm, x, 0.4); return Math.max(l / long * 0.4, Math.hypot(e[0] - f[0], e[1] - f[1]) / 0.4); };
  let nx = -(q[1] - p[1]) / l, ny = (q[0] - p[0]) / l; if (nx * ((c[0] + d[0]) / 2 - p[0]) + ny * ((c[1] + d[1]) / 2 - p[1]) > 0) { nx = -nx; ny = -ny; }
  return [{ type: 'faitage', p, q, dp: dens(u[0]), dq: dens(v[0]), long, nx, ny, bord: true }];
}

// Rives d'un versant en chantier : lues sur la photo, mises à l'échelle de ce versant
function rivesSimples(pan, Hm) {
  const Hi = pan.rives && inverse(Hm); if (!Hi) return []; let debut = 0, avant = null;
  const ecart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), dens = ([x, y]) => Math.max(ecart(appliquer(Hm, x - 0.2, y), appliquer(Hm, x + 0.2, y)), ecart(appliquer(Hm, x, y - 0.2), appliquer(Hm, x, y + 0.2))) / 0.4;
  return pan.rives.map((a) => { const u = appliquer(Hi, ...a.p), v = appliquer(Hi, ...a.q), long = ecart(u, v); debut = avant && ecart(avant, a.p) < 1 ? debut : 0; const r = { ...a, dp: dens(u), dq: dens(v), long, debut }; debut += long; avant = a.q; return r; });
}

// Contour du pan moins les zones à garder : part couverte de chaque pixel
async function masqueDuPan(pan, W, H) {
  const mc = document.createElement('canvas');
  mc.width = W; mc.height = H;
  const mx = mc.getContext('2d', { willReadFrequently: true });
  if (pan.masque) {
    const im = new Image();
    im.src = pan.masque;
    await im.decode();
    mx.drawImage(im, 0, 0, W, H);
  } else {
    mx.fillStyle = '#fff';
    mx.beginPath();
    pan.coins.forEach(([x, y], i) => (i ? mx.lineTo(x, y) : mx.moveTo(x, y)));
    mx.closePath(); mx.fill();
  }
  mx.globalCompositeOperation = 'destination-out';
  for (const ex of pan.exclusions || []) {
    mx.beginPath();
    ex.forEach(([x, y], i) => (i ? mx.lineTo(x, y) : mx.moveTo(x, y)));
    mx.closePath(); mx.fill();
  }
  return mx.getImageData(0, 0, W, H).data;
}

// Lumière du toit d'origine : seulement les grands dégradés de chaque pan (soleil, versant à l'ombre), pas les coulures
// ni la mousse des anciennes tuiles. Calculée en petit, puis remise à la taille de la photo.
function lumiereDuToit(L, panIdx, alpha, pans, petit, W, H) {
  const e = Math.max(1, Math.round(Math.max(W, H) / 400)), w = Math.ceil(W / e), h = Math.ceil(H / e), n = w * h, sigma = Math.max(w, h) / 30;
  const refs = [], cartes = [];
  let lum = 0, nb = 0;
  for (let p = 0; p < pans.length; p++) {
    // en chantier, la luminosité de la photo est celle des liteaux et des tuiles déposées : éclairage uniforme
    if (pans[p].chantier) { cartes.push(null); continue; }
    const s = new Float32Array(n), m = new Float32Array(n), ech = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (panIdx[i] !== p || petit[i]) continue; const j = ((y / e) | 0) * w + ((x / e) | 0); s[j] += L[i]; m[j]++; if (i % 5 === 0) ech.push(L[i]); }
    if (!ech.length) { cartes.push(null); continue; }
    const med = mediane(ech) || 1, plein = new Float32Array(n), garde = new Float32Array(n);
    let tot = 0;
    for (let j = 0; j < n; j++) if (m[j] > 0.6 * e * e) { plein[j] = 1; tot++; s[j] /= m[j]; } else s[j] = 0;
    // le bord du pan (rive, égout, solin) et les points très sombres ou très clairs ne sont pas la lumière du toit
    const bord = flou(plein, w, h, 1.6); let reste = 0;
    for (let j = 0; j < n; j++) if (plein[j] && s[j] > med * 0.62 && s[j] < med * 1.45) { garde[j] = bord[j] > 0.97 ? 1 : 0.001; reste += garde[j]; }
    if (reste < 0.15 * tot) for (let j = 0; j < n; j++) garde[j] = plein[j];
    const num = new Float32Array(n); for (let j = 0; j < n; j++) num[j] = s[j] * garde[j];
    const a = flou(num, w, h, sigma), b = flou(garde, w, h, sigma), c = new Float32Array(n);
    // au milieu d'un petit toit de lucarne, loin de toute mesure : la lumière d'ensemble du versant
    if (petit.some((v) => v)) { const a2 = flou(num, w, h, 4 * sigma), b2 = flou(garde, w, h, 4 * sigma); for (let j = 0; j < n; j++) { const k = 0.05 * Math.max(0, 1 - 2 * b[j]); a[j] += k * (b2[j] > 1e-3 ? a2[j] / b2[j] : med); b[j] += k; } }
    for (let j = 0; j < n; j++) { c[j] = b[j] > 1e-5 ? a[j] / b[j] : med; if (plein[j]) refs.push(c[j]); }
    for (let j = 0; j < n; j++) if (garde[j] > 0.5) { lum += s[j]; nb++; }
    cartes.push(c);
  }
  // une seule référence pour tout le toit : un pan à l'ombre reste à l'ombre
  const ref = mediane(refs) || 1, ratio = new Float32Array(W * H).fill(1);
  for (let y = 0; y < H; y++) {
    const v = Math.min(h - 1.001, Math.max(0, (y + 0.5) / e - 0.5)), y0 = v | 0, fy = v - y0;
    for (let x = 0; x < W; x++) {
      const i = y * W + x, c = alpha[i] > 0 && panIdx[i] >= 0 ? cartes[panIdx[i]] : null; if (!c) continue;
      const u = Math.min(w - 1.001, Math.max(0, (x + 0.5) / e - 0.5)), x0 = u | 0, fx = u - x0, j = y0 * w + x0;
      const q = (c[j] * (1 - fx) + c[j + 1] * fx) * (1 - fy) + (c[j + w] * (1 - fx) + c[j + w + 1] * fx) * fy;
      ratio[i] = Math.min(Math.max(q / ref, 0.45), 1.35);
    }
  }
  return { ratio, lumPhoto: nb ? lum / nb : 0 };
}

// Relief des tuiles en place (rangs, ondes, joints), sans les grandes taches : pour le mode « seulement la couleur »
function reliefDuToit(L, panIdx, pans, W, H) {
  const relief = new Float32Array(W * H).fill(1), sigma = Math.max(3, Math.max(W, H) / 120);
  for (let p = 0; p < pans.length; p++) {
    const m = new Float32Array(W * H), l = new Float32Array(W * H); let n = 0;
    for (let i = 0; i < W * H; i++) if (panIdx[i] === p) { m[i] = 1; l[i] = L[i]; n++; }
    if (!n) continue;
    const a = flou(l, W, H, sigma), b = flou(m, W, H, sigma);
    for (let i = 0; i < W * H; i++) if (panIdx[i] === p) relief[i] = Math.min(Math.max(L[i] / (a[i] / (b[i] + 1e-4) + 1), 0.25), 1.9);
  }
  return relief;
}

// Prépare les calques du rendu (lent) ; composer() applique ensuite les réglages (rapide).
// photo : canvas de la photo ; pans : pans avec coins, dimensions, exclusions ; tuile : réglages de la tuile
export async function preparerRendu(photo, pans, tuile, colorisId) {
  const tex = await chargerTexture(colorisId);
  const W = photo.width, H = photo.height, N = W * H;
  const src = photo.getContext('2d').getImageData(0, 0, W, H).data;
  const panIdx = new Int16Array(N).fill(-1), couvre = new Float32Array(N);
  pans = pans.filter((p) => p.coins);
  for (let p = 0; p < pans.length; p++) {
    const md = await masqueDuPan(pans[p], W, H);
    for (let i = 0; i < N; i++) { const a = md[i * 4 + 3] / 255; if (a > couvre[i]) couvre[i] = a; if (a > 0.5) panIdx[i] = p; }
  }
  // bord adouci sur un pixel, pour ne pas voir d'escalier entre les tuiles neuves et la photo
  // et vrai bord relu sur la photo (pas sur un chantier : les liteaux n'ont pas de bord franc)
  const { alpha, fond } = detourer(src, couvre, flouBoite(couvre, W, H, 1), W, H, (i) => panIdx[i] >= 0 && !(pans[panIdx[i]].chantier && !(pans[panIdx[i]].plan || {}).echelle),
    pans.length > 0 && pans.every((p) => (p.plan || {}).precis));
  // le bord dépasse un peu le masque : chaque pixel du bord prend le versant de son voisin, de proche en proche
  for (let t = 0; t < 8; t++) {
    let reste = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (alpha[i] > 0 && panIdx[i] === -1) { for (const j of [i - 1, i + 1, i - W, i + W, i - W - 1, i - W + 1, i + W - 1, i + W + 1]) if (panIdx[j] >= 0) { panIdx[i] = -2 - panIdx[j]; reste++; break; } } }
    if (!reste) break;
    for (let i = 0; i < N; i++) if (panIdx[i] < -1) panIdx[i] = -2 - panIdx[i];
  }

  // tuiles neuves, versant par versant
  const profil = profilTuile({ ...tuile, modeleId: tuile.id }, tex.mode), clarte = new Float32Array(N).fill(1), chantier = new Uint8Array(N);
  const geos = geometriePose(pans), aretes = [], garde = new Uint8Array(N), partout = new Uint8Array(N), lucarnes = new Set();
  for (let i = 0; i < N; i++) partout[i] = alpha[i] > 0 ? 1 : 0;
  const L = new Float32Array(N), petit = new Uint8Array(N);
  for (let i = 0; i < N; i++) L[i] = 0.299 * src[i * 4] + 0.587 * src[i * 4 + 1] + 0.114 * src[i * 4 + 2];
  for (const geo of new Set(geos)) if (geo.petitsToits && geo.petitsToits.length) pansDesPetitsToits(geo, alpha, petit, W, H);
  // fenêtres de toit et panneaux : presque à plat, donc presque pas d'ombre
  const plat = new Uint8Array(N); for (const geo of new Set(geos)) for (const q of geo.plats || []) remplirQuad(q, W, H, (i) => { plat[i] = 1; });
  // chaque versant (parfois en plusieurs morceaux, coupé par une lucarne ou une échelle) et ce qui est posé dessus
  const versants = new Map();
  for (const [p, geo] of geos.entries()) {
    if (!(geo.largeurBas > 0) || !(geo.rampant > 0)) continue;
    const Hm = transformPan(geo, 0), Hinv = Hm && inverse(Hm);
    if (!Hinv) continue;
    const cle = geo === pans[p] ? `p${p}` : geo.id, v = versants.get(cle) || { geo, Hm, Hinv, morceaux: [] };
    v.morceaux.push(p); versants.set(cle, v);
    if (geo.lucarnes && geo.lucarnes.length) lucarnes.add(geo);
  }
  for (const v of versants.values()) v.objets = objetsDuVersant(v.Hm, v.geo.largeurBas, v.geo.rampant, (i) => (petit[i] ? 2 : alpha[i] > 0.5 && v.morceaux.includes(panIdx[i]) ? 1 : plat[i] ? 3 : 0), W, H);
  // côté du soleil : d'après l'ombre des lucarnes sur l'ancien toit, sinon d'après les versants les plus clairs
  let cote = 0; for (const v of versants.values()) if (!cote && v.objets && !v.morceaux.some((p) => pans[p].chantier)) cote = coteDesOmbres(v.objets, v.Hm, L, W, H);
  const soleilFranc = cote !== 0; if (!cote) for (const v of versants.values()) cote = v.geo.cote || cote;
  cote = cote || -1; let plusClair = 0;
  for (const v of versants.values()) { v.lumiere = eclairage(v.Hm, v.geo.largeurBas, v.geo.rampant, W, H, v.geo.focale, v.geo.haut, cote); plusClair = Math.max(plusClair, v.lumiere.recoit); }
  for (const { geo, Hm, Hinv, morceaux, objets, lumiere } of versants.values()) {
    aretes.push(...(geo.aretes || [...faitageSimple(geo, Hm), ...rivesSimples(geo, Hm)]));
    for (let i = 0; i < N; i++) garde[i] = alpha[i] > 0 && morceaux.includes(panIdx[i]) ? 1 : 0;
    // morceaux d'un même versant : le même dessin, les rangs se suivent
    poserMotif(motifTuile(profil, lumiere.vue, lumiere.soleil), Hinv, geo.rampant, garde, clarte, W, H);
    if (objets) poserOmbres(objets, ombresDuVersant(objets, lumiere.soleil, soleilFranc), Hinv, garde, clarte, W, H);
    // en chantier, la photo ne dit pas quel versant est à l'ombre : c'est son orientation qui le dit
    if (morceaux.some((p) => pans[p].chantier)) { const k = Math.max(0.72, lumiere.recoit / plusClair); for (let i = 0; i < N; i++) if (garde[i]) { chantier[i] = 1; clarte[i] *= k; } }
  }
  for (const plan of lucarnes) dessinerLucarnes(plan, profil, alpha, clarte, cote, W, H);
  poserAretes(aretes, partout, clarte, W, H, cote);
  for (const { geo, lumiere } of versants.values()) if (geo.petitsToits && geo.petitsToits.length) dessinerPetitsToits(geo, profil, partout, clarte, cote, lumiere.recoit, W, H);

  const { ratio, lumPhoto } = lumiereDuToit(L, panIdx, alpha, pans, petit, W, H);
  // coloris gris (ardoise, anthracite…) : les photos fabricant ont souvent une dominante (ciel, herbe) qui
  // donnerait un toit vert ou bleu ; on garde un gris presque neutre
  let moyenne = tex.moyenne;
  if (/ardois|anthrac|noir|gris|graphit|schiste/i.test(`${tuile.coloris || ''} ${colorisId}`)) {
    const m = (moyenne[0] + moyenne[1] + moyenne[2]) / 3;
    moyenne = [m + (moyenne[0] - m) * 0.25, m + (moyenne[1] - m) * 0.25, m + (moyenne[2] - m) * 0.25 + 0.012 * m];
  }
  const lumTex = 0.299 * tex.moyenne[0] + 0.587 * tex.moyenne[1] + 0.114 * tex.moyenne[2];
  // exposition automatique : à mi-chemin (géométrique) entre la photo fabricant et la photo du toit
  const expoAuto = Math.min(Math.max(Math.sqrt((lumPhoto || lumTex) / lumTex), 0.55), 1.1);
  let relief = null;
  return { W, H, src: fond, moyenne, clarte, alpha, ratio, expoAuto, chantier, seed: hash(colorisId), relief: () => (relief ||= reliefDuToit(L, panIdx, pans, W, H)) };
}

// Compose le rendu final avec les réglages { exposition, saturation, lumiere } (1 = neutre)
// mode « pose » (par défaut) : toutes les tuiles sont neuves, dessinées rang par rang ; mode « couleur » : on garde les
// tuiles en place et on change seulement leur couleur (toujours des tuiles neuves sur un chantier, liteaux à nu)
export function composer(calques, reglages, cible) {
  const { W, H, src, moyenne, clarte, alpha, ratio, expoAuto, chantier } = calques;
  const pose = reglages.mode !== 'couleur', relief = pose ? null : calques.relief();
  const expo = expoAuto * (reglages.exposition ?? 1);
  const sat = reglages.saturation ?? 0.9;
  const force = reglages.lumiere ?? 1;
  const gris = (moyenne[0] + moyenne[1] + moyenne[2]) / 3, base = moyenne.map((v) => gris + (v - gris) * sat);
  cible.width = W; cible.height = H;
  const ctx = cible.getContext('2d');
  const out = ctx.createImageData(W, H);
  const d = out.data;
  const rand = rng(calques.seed);
  // un creux de tuile à l'ombre est plus rouge, plus profond ; une arête au soleil plus claire et plus pâle : chaque couleur
  // suit la lumière à sa façon. Tables toutes faites, une par couleur, pour aller vite
  const PASSE = 512, tables = base.map((b) => { const e = 1 + 0.32 * (gris - b) / Math.max(gris, 1); return Float32Array.from({ length: PASSE + 1 }, (_, i) => (i / PASSE * 3) ** e); });
  for (let i = 0; i < W * H; i++) {
    const o = i * 4, a = alpha[i];
    d[o + 3] = 255;
    if (a <= 0) { d[o] = src[o]; d[o + 1] = src[o + 1]; d[o + 2] = src[o + 2]; continue; }
    const k = Math.pow(ratio[i], force) * expo * (1 + (rand() - 0.5) * 0.045), t = Math.min(PASSE, Math.max(0, (pose || chantier[i] ? clarte[i] : Math.pow(relief[i], 1.15)) / 3 * PASSE)) | 0;
    for (let c = 0; c < 3; c++) { let v = base[c] * k * tables[c][t]; if (v > 215) v = 215 + 40 * (1 - Math.exp(-(v - 215) / 40)); d[o + c] = src[o + c] * (1 - a) + v * a; }
  }
  ctx.putImageData(out, 0, 0);
  return cible;
}

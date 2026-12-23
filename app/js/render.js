// Rendu avant/après dans le navigateur, sans IA :
// 1. pour chaque pan, une couverture neuve est construite en vraie grandeur avec les
//    rangs de la photo fabricant, à l'échelle de la tuile (largeur utile, pureau) ;
// 2. elle est projetée sur la photo par homographie (4 coins touchés par le couvreur) ;
// 3. la lumière basse fréquence de la photo d'origine est reportée (ombres, dégradés) ;
// 4. les zones à garder (lucarnes, cheminées) ne sont pas touchées.

import { transformPan, inverse, appliquer } from './geom.js';

const MARGE = 1.2; // m de couverture en plus autour du pan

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

// Une seule teinte par toit (choix de Gabriel) : la photo fabricant mélange des tuiles plus claires, plus grises ou
// plus rouges ; on ramène chaque tuile à la couleur moyenne en gardant son dessin (ombres, joints, ondes).
function uneSeuleTeinte(img, meta) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const cx = c.getContext('2d', { willReadFrequently: true });
  cx.drawImage(img, 0, 0);
  const W = c.width, im = cx.getImageData(0, 0, W, c.height), d = im.data;
  const plate = (meta.mode || 'plate') === 'plate';
  // couleur moyenne de chaque colonne de chaque rang
  const rangs = meta.rows.map((row) => {
    const y0 = Math.max(0, Math.round(row.y0)), y1 = Math.min(c.height, Math.round(row.y1));
    const col = new Float64Array(W * 3);
    for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 3; k++) col[x * 3 + k] += d[(y * W + x) * 4 + k] / (y1 - y0);
    return { y0, y1, col, j: row.joints };
  });
  const moy = [0, 0, 0];
  let n = 0;
  for (const { col, j } of rangs) for (let x = Math.max(0, Math.round(j[0])); x < Math.min(W, j[j.length - 1]); x++) { n++; for (let k = 0; k < 3; k++) moy[k] += col[x * 3 + k]; }
  if (!n) return img;
  for (let k = 0; k < 3; k++) moy[k] /= n;
  for (const { y0, y1, col, j } of rangs) {
    const gain = new Float64Array(W * 3).fill(1);
    const poser = (a, b, xa, xb) => {
      // moyenne sur [a, b[, appliquée aux colonnes [xa, xb[
      for (let k = 0; k < 3; k++) {
        let m = 0;
        for (let x = a; x < b; x++) m += col[x * 3 + k];
        const g = Math.min(2.2, Math.max(0.45, moy[k] / (m / (b - a) || 1)));
        for (let x = xa; x < xb; x++) gain[x * 3 + k] = g;
      }
    };
    if (plate) {
      // joints pas toujours tous repérés : moyenne glissante d'environ une demi-tuile
      const r = Math.max(2, Math.round(meta.tileW * 0.25));
      for (let x = 0; x < W; x++) poser(Math.max(0, x - r), Math.min(W, x + r + 1), x, x + 1);
    } else {
      for (let i = 0; i + 1 < j.length; i++) {
        const a = Math.max(0, Math.round(j[i])), b = Math.min(W, Math.round(j[i + 1]));
        if (b > a) poser(a, b, a, b);
      }
    }
    for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 3; k++) d[(y * W + x) * 4 + k] *= gain[x * 3 + k];
  }
  cx.putImageData(im, 0, 0);
  return c;
}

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
    cx.drawImage(img, 0, 0, 32, 32);
    const d = cx.getImageData(0, 0, 32, 32).data;
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    const n = d.length / 4;
    meta.moyenne = [r / n, g / n, b / n];
    meta.img = uneSeuleTeinte(img, meta);
    return meta;
  })();
  texCache.set(id, p);
  try { return await p; } catch (e) { texCache.delete(id); throw e; }
}

// Densité de la photo (px par m) aux coins du pan, pour choisir la résolution de la texture
function densiteMax(H, pan) {
  let best = 0;
  const pts = [[0, 0], [pan.largeurBas, 0], [pan.largeurBas, pan.rampant], [0, pan.rampant]];
  for (const [x, y] of pts) {
    const p0 = appliquer(H, x + MARGE, y + MARGE);
    const p1 = appliquer(H, x + MARGE + 0.1, y + MARGE);
    const p2 = appliquer(H, x + MARGE, y + MARGE + 0.1);
    best = Math.max(best, Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) * 10, Math.hypot(p2[0] - p0[0], p2[1] - p0[1]) * 10);
  }
  return best;
}

// Couverture neuve en vraie grandeur (canvas), ppm pixels par mètre
function construireCouverture(pan, tuile, tex, ppm, seed) {
  const W = Math.ceil((Number(pan.largeurBas) + 2 * MARGE) * ppm);
  const Hh = Math.ceil((Number(pan.rampant) + 2 * MARGE) * ppm);
  const c = document.createElement('canvas');
  c.width = W; c.height = Hh;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  const rand = rng(seed);
  const tw = (tuile.largeurUtile / 100) * ppm;
  const pu = (tuile.pureau / 100) * ppm;
  const sx = tw / tex.tileW;
  const rows = tex.rows;
  // les rangs partent de l'égout (bas du pan)
  const yEgout = (Number(pan.rampant) + MARGE) * ppm;
  const nHaut = Math.ceil(yEgout / pu) + 1;
  const nBas = Math.ceil((Hh - yEgout) / pu) + 1;
  // plate : rangs décalés au hasard, morceaux de rangs mélangés ;
  // emboîtement : joints alignés (droit) ou décalés d'une demi-tuile (croisé), rangs entiers de la photo
  const mode = tex.mode || 'plate';
  const x0 = -rand() * tw;
  for (let r = -nBas; r < nHaut; r++) {
    const y1 = yEgout - r * pu;
    const y0 = y1 - pu;
    const impair = ((r % 2) + 2) % 2;
    let x = mode === 'plate' ? -(impair * 0.5 + rand()) * tw
      : mode === 'croise' ? x0 - impair * 0.5 * tw : x0;
    while (x < W) {
      const row = rows[Math.floor(rand() * rows.length)];
      const j = row.joints;
      const k0 = mode === 'plate' ? Math.floor(rand() * (j.length - 1)) : 0;
      const k1 = mode === 'plate' ? k0 + 1 + Math.floor(rand() * (j.length - 1 - k0)) : j.length - 1;
      const segW = j[k1] - j[k0];
      const dw = segW * sx;
      ctx.drawImage(tex.img, j[k0], row.y0, segW, row.y1 - row.y0, x, y0, dw + 0.5, pu + 0.5);
      // chaque tuile un peu différente (cuisson, patine) : sans ça, le toit a l'air imprimé
      for (let k = k0; k < k1; k++) {
        const t = (rand() - 0.5) * 0.08;
        ctx.fillStyle = t < 0 ? `rgba(0,0,0,${-t})` : `rgba(255,240,225,${t * 0.6})`;
        ctx.fillRect(x + (j[k] - j[k0]) * sx, y0, (j[k + 1] - j[k]) * sx + 0.5, pu + 0.5);
      }
      x += dw;
    }
  }
  // relief : le nez de chaque rang fait de l'ombre sur le rang du dessous, et accroche la lumière
  for (let r = -nBas; r < nHaut; r++) {
    const yNez = yEgout - r * pu;
    // tuile plate : rangs fins, vus de loin surtout par cette ombre ; plus marquée, sinon les rangs se perdent
    // dans les nuances d'une tuile à l'autre
    const plate = mode === 'plate';
    const hO = Math.max(2, pu * (plate ? 0.3 : 0.22));
    const ombre = ctx.createLinearGradient(0, yNez, 0, yNez + hO);
    ombre.addColorStop(0, `rgba(0,0,0,${plate ? 0.65 : 0.5})`); ombre.addColorStop(0.35, `rgba(0,0,0,${plate ? 0.34 : 0.22})`); ombre.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = ombre;
    ctx.fillRect(0, yNez, W, hO);
    const hL = Math.max(1, pu * 0.07);
    const lum = ctx.createLinearGradient(0, yNez - hL, 0, yNez);
    lum.addColorStop(0, 'rgba(255,245,235,0)'); lum.addColorStop(1, 'rgba(255,245,235,0.14)');
    ctx.fillStyle = lum;
    ctx.fillRect(0, yNez - hL, W, hL);
    // le haut de chaque rang passe sous le rang du dessus : un peu plus sombre
    const hH = pu * 0.25;
    const haut = ctx.createLinearGradient(0, yNez - pu, 0, yNez - pu + hH);
    haut.addColorStop(0, 'rgba(0,0,0,0.12)'); haut.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = haut;
    ctx.fillRect(0, yNez - pu, W, hH);
  }
  // faîtage simplifié (pas sur une croupe)
  if (pan.forme !== 'triangle' && pan.faitage !== false) {
    const fh = 0.16 * ppm, y0 = MARGE * ppm;
    const [r, g, b] = tex.moyenne.map((v) => v * 0.8);
    const grad = ctx.createLinearGradient(0, y0, 0, y0 + fh);
    const col = (k) => `rgb(${r * k | 0},${g * k | 0},${b * k | 0})`;
    grad.addColorStop(0, col(0.65)); grad.addColorStop(0.35, col(1.1));
    grad.addColorStop(0.7, col(0.95)); grad.addColorStop(1, col(0.6));
    ctx.fillStyle = grad;
    ctx.fillRect(0, y0, W, fh);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    const L = 0.42 * ppm;
    for (let x = rand() * L; x < W; x += L) ctx.fillRect(x, y0, Math.max(2, 0.025 * ppm), fh);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0, y0 + fh, W, Math.max(2, 0.03 * ppm));
  }
  return c;
}

// Pyramide de niveaux (mipmaps) pour éviter le moiré au loin
function pyramide(canvas) {
  const niveaux = [];
  let cur = canvas;
  for (;;) {
    const d = cur.getContext('2d').getImageData(0, 0, cur.width, cur.height);
    niveaux.push({ w: cur.width, h: cur.height, d: d.data });
    if (cur.width <= 8 || cur.height <= 8 || niveaux.length > 10) break;
    const n = document.createElement('canvas');
    n.width = Math.max(1, cur.width >> 1); n.height = Math.max(1, cur.height >> 1);
    const nc = n.getContext('2d');
    nc.imageSmoothingQuality = 'high';
    nc.drawImage(cur, 0, 0, n.width, n.height);
    cur = n;
  }
  return niveaux;
}

function echantillon(niv, u, v, out, o) {
  const { w, h, d } = niv;
  u = Math.min(Math.max(u - 0.5, 0), w - 1.001);
  v = Math.min(Math.max(v - 0.5, 0), h - 1.001);
  const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0;
  const i00 = (y0 * w + x0) * 4, i10 = i00 + 4, i01 = i00 + w * 4, i11 = i01 + 4;
  for (let c = 0; c < 3; c++) {
    const a = d[i00 + c] + (d[i10 + c] - d[i00 + c]) * fx;
    const b = d[i01 + c] + (d[i11 + c] - d[i01 + c]) * fx;
    out[o + c] = a + (b - a) * fy;
  }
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
function dessinerLucarnes(pans, tuile, tex, colorisId, couleur, alpha, W, H) {
  const vus = new Set();
  for (const { plan } of pans) {
    if (!plan || !plan.lucarnes || !plan.lucarnes.length || !(plan.largeurBas > 0) || vus.has(plan.id)) continue;
    vus.add(plan.id);
    const Hm = transformPan(plan, 0), Hinv = Hm && inverse(Hm);
    if (!Hinv) continue;
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    for (const [n, l] of plan.lucarnes.entries()) {
      const av = l.faces[0], [A, D, G] = av.coins;
      // échelle prise sur le grand versant à cet endroit (la lucarne est à peine plus près)
      const milieu = [(D[0] + G[0]) / 2, (D[1] + G[1]) / 2];
      const m = appliquer(Hinv, ...milieu), pxX = dist(appliquer(Hm, m[0] + 0.5, m[1]), appliquer(Hm, m[0] - 0.5, m[1])), pxY = dist(appliquer(Hm, m[0], m[1] + 0.5), appliquer(Hm, m[0], m[1] - 0.5));
      const corde = G[1] + (D[1] - G[1]) * (A[0] - G[0]) / (D[0] - G[0]);
      // en croupe, tous les petits pans montent à la même hauteur : même nombre de rangs partout
      const rampant = Math.max(0.4, (corde - A[1]) / pxY);
      const x0 = Math.max(0, Math.floor(Math.min(...l.faces.flatMap((f) => f.coins.map((c) => c[0])))) - 6), x1 = Math.min(W, Math.ceil(Math.max(...l.faces.flatMap((f) => f.coins.map((c) => c[0])))) + 6);
      const y0 = Math.max(0, Math.floor(A[1]) - 6), y1 = Math.min(H, Math.ceil(Math.max(...l.faces.flatMap((f) => f.coins.map((c) => c[1])))) + 6);
      const w = x1 - x0, h = y1 - y0;
      if (w < 8 || h < 8) continue;
      const poser = (cv) => {
        const d = cv.getContext('2d').getImageData(0, 0, w, h).data;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const a = d[(y * w + x) * 4 + 3] / 255, i = (y + y0) * W + x + x0;
          if (a <= 0 || alpha[i] <= 0) continue;
          for (let k = 0; k < 3; k++) couleur[i * 3 + k] += (d[(y * w + x) * 4 + k] - couleur[i * 3 + k]) * a;
        }
      };
      const toile = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
      for (const [k, f] of l.faces.entries()) {
        const [S, d, g] = f.coins;
        const pan = { id: `${plan.id}-l${n}-${k}`, forme: 'triangle', coins: f.coins, faitage: false, rampant,
          largeurBas: Math.max(0.6, f.cote === 'avant' ? dist(d, g) / pxX : dist(d, g) / pxY) };
        const T = transformPan(pan, MARGE), Ti = T && inverse(T);
        if (!Ti) continue;
        const ppm = Math.min(400, Math.max(60, densiteMax(T, pan) * 1.2));
        const niveaux = pyramide(construireCouverture(pan, tuile, tex, ppm, hash(`${pan.id}|${colorisId}`)));
        const c = toile(), cx = c.getContext('2d'), im = cx.createImageData(w, h), e = new Float32Array(3), s = new Float32Array(3);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          // 4 sous-pixels : les petits pans sont très écrasés par la perspective
          e[0] = e[1] = e[2] = 0;
          for (let q = 0; q < 4; q++) {
            const p = appliquer(Ti, x + x0 + 0.25 + 0.5 * (q & 1), y + y0 + 0.25 + 0.5 * (q >> 1));
            const niv = Math.min(niveaux.length - 1, Math.max(0, Math.round(Math.log2(ppm * Math.hypot(Ti[0], Ti[3]) * 0.6 + 1e-6))));
            echantillon(niveaux[niv], (p[0] * ppm) / 2 ** niv, (p[1] * ppm) / 2 ** niv, s, 0);
            for (let b = 0; b < 3; b++) e[b] += s[b] / 4;
          }
          const o = (y * w + x) * 4;
          for (let b = 0; b < 3; b++) im.data[o + b] = e[b] * (f.lumiere || 1) * (f.cote === 'joue' ? 0.92 : 1.04);
          im.data[o + 3] = 255;
        }
        cx.putImageData(im, 0, 0);
        cx.globalCompositeOperation = 'destination-in';
        cx.beginPath(); cx.moveTo(S[0] - x0, S[1] - y0); cx.lineTo(d[0] - x0, d[1] - y0); cx.lineTo(g[0] - x0, g[1] - y0); cx.closePath(); cx.fill();
        poser(c);
      }
      // noue (joint creux avec le grand versant), puis arêtiers
      const c = toile(), cx = c.getContext('2d');
      cx.lineCap = 'round';
      const trait = (p, q, ep, col, dy = 0) => { cx.strokeStyle = col; cx.lineWidth = ep; cx.beginPath(); cx.moveTo(p[0] - x0, p[1] - y0 + dy); cx.lineTo(q[0] - x0, q[1] - y0 + dy); cx.stroke(); };
      const ep = Math.max(2.2, 0.16 * pxY);
      for (const f of l.faces) if (f.cote === 'joue') {
        const bas = f.coins[1][1] > f.coins[2][1] ? f.coins[1] : f.coins[2];
        trait(A, bas, Math.max(1.6, ep * 0.6), 'rgba(25,18,15,0.6)');
      }
      const [r, g, b] = tex.moyenne;
      for (const [p, q] of l.aretes) {
        trait(p, q, ep + 1.2, 'rgba(20,14,12,0.45)', 0.8);
        trait(p, q, ep, `rgb(${r * 0.86 | 0},${g * 0.86 | 0},${b * 0.86 | 0})`);
        trait(p, q, ep * 0.35, `rgba(${Math.min(255, r * 1.15) | 0},${Math.min(255, g * 1.15) | 0},${Math.min(255, b * 1.15) | 0},0.8)`, -ep * 0.2);
      }
      poser(c);
    }
  }
}

// Prépare les calques du rendu (lent) ; composer() applique ensuite les réglages (rapide).
// photo : canvas de la photo ; pans : pans avec coins, dimensions, exclusions ; tuile : réglages de la tuile
export async function preparerRendu(photo, pans, tuile, colorisId) {
  const tex = await chargerTexture(colorisId);
  const W = photo.width, H = photo.height;
  const src = photo.getContext('2d').getImageData(0, 0, W, H).data;
  const couleur = new Float32Array(W * H * 3);
  // couleur de la nouvelle tuile sans son relief (nuances d'une tuile à l'autre seulement), pour le rendu « relief de la photo »
  const couleurFlou = new Float32Array(W * H * 3);
  const alpha = new Float32Array(W * H);
  const panIdx = new Int16Array(W * H).fill(-1);
  // toit en chantier (liteaux à nu) : la nouvelle tuile y est toujours dessinée rang par rang
  const chantier = new Uint8Array(W * H);
  const echant = new Float32Array(3), echant2 = new Float32Array(3), echant3 = new Float32Array(3);
  const couvertures = new Map();

  for (let p = 0; p < pans.length; p++) {
    const pan = pans[p];
    if (!pan.coins) continue;
    // morceaux d'un même versant (coupé par une lucarne, une échelle) : une seule couverture pour tout le
    // versant, pour que les rangs et les joints se suivent d'un morceau à l'autre
    const geo = pan.plan && pan.plan.coins && pan.plan.largeurBas > 0 && pan.plan.rampant > 0 ? pan.plan : pan;
    if (!(geo.largeurBas > 0) || !(geo.rampant > 0)) continue;
    const Hm = transformPan(geo, MARGE); // m -> px photo
    if (!Hm) continue;
    const Hinv = inverse(Hm);
    if (!Hinv) continue;
    const cle = geo === pan ? `p${p}` : `v${geo.id}`;
    if (!couvertures.has(cle)) {
      const dens = densiteMax(Hm, geo);
      const maxPpm = Math.sqrt(12e6 / ((geo.largeurBas + 2 * MARGE) * (geo.rampant + 2 * MARGE)));
      const ppm = Math.min(Math.max(dens * 1.2, 30), 500, maxPpm);
      const seed = hash(`${geo.id}|${colorisId}|${geo.largeurBas}|${geo.rampant}`);
      couvertures.set(cle, { ppm, niveaux: pyramide(construireCouverture(geo, tuile, tex, ppm, seed)) });
    }
    const { ppm, niveaux } = couvertures.get(cle);

    // masque du pan moins les zones à garder (dessiné en canvas pour l'anticrénelage)
    const mc = document.createElement('canvas');
    mc.width = W; mc.height = H;
    const mx = mc.getContext('2d');
    if (pan.masque) {
      // contour trouvé par la détection automatique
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
    const md = mx.getImageData(0, 0, W, H).data;
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    if (pan.masque) { x0 = 0; y0 = 0; x1 = W - 1; y1 = H - 1; }
    else for (const [x, y] of pan.coins) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    x0 = Math.max(0, Math.floor(x0) - 1); y0 = Math.max(0, Math.floor(y0) - 1);
    x1 = Math.min(W - 1, Math.ceil(x1) + 1); y1 = Math.min(H - 1, Math.ceil(y1) + 1);

    const h = Hinv;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x;
        const a = md[i * 4 + 3] / 255;
        if (a <= 0) continue;
        const px = x + 0.5, py = y + 0.5;
        const X = h[0] * px + h[1] * py + h[2];
        const Y = h[3] * px + h[4] * py + h[5];
        const Z = h[6] * px + h[7] * py + h[8];
        const u = (X / Z) * ppm, v = (Y / Z) * ppm;
        const z2 = Z * Z;
        const dux = ((h[0] * Z - X * h[6]) / z2) * ppm, duy = ((h[1] * Z - X * h[7]) / z2) * ppm;
        const dvx = ((h[3] * Z - Y * h[6]) / z2) * ppm, dvy = ((h[4] * Z - Y * h[7]) / z2) * ppm;
        // filtrage anisotrope : le toit vu d'en bas écrase les rangs dans un sens ; un seul niveau de la pyramide
        // choisi sur la plus grande emprise noyait les rangs fins (tuile plate) dans le flou. On prend le niveau
        // de la petite emprise et plusieurs échantillons le long de la grande.
        const ex = Math.hypot(dux, dvx), ey = Math.hypot(duy, dvy);
        const eMax = Math.max(ex, ey), eMin = Math.min(ex, ey);
        const nEch = Math.min(4, Math.max(1, Math.round(eMax / Math.max(eMin, 1))));
        let lod = Math.log2(Math.max(eMax / nEch, 1)) - 0.3;
        lod = Math.min(Math.max(lod, 0), niveaux.length - 1);
        const l0 = Math.floor(lod), f = lod - l0;
        const s0 = 2 ** l0;
        const [au, av] = ex >= ey ? [dux, dvx] : [duy, dvy];
        echant[0] = echant[1] = echant[2] = 0;
        for (let k = 0; k < nEch; k++) {
          const t = nEch > 1 ? (k + 0.5) / nEch - 0.5 : 0;
          const uk = u + au * t, vk = v + av * t;
          echantillon(niveaux[l0], uk / s0, vk / s0, echant3, 0);
          if (f > 0.01 && l0 + 1 < niveaux.length) {
            const s1 = s0 * 2;
            echantillon(niveaux[l0 + 1], uk / s1, vk / s1, echant2, 0);
            for (let c = 0; c < 3; c++) echant3[c] += (echant2[c] - echant3[c]) * f;
          }
          for (let c = 0; c < 3; c++) echant[c] += echant3[c] / nEch;
        }
        const o = i * 3;
        couleur[o] = echant[0]; couleur[o + 1] = echant[1]; couleur[o + 2] = echant[2];
        const lf = Math.min(Math.floor(Math.log2(Math.max(eMax, 1))) + 3, niveaux.length - 1), sf = 2 ** lf;
        echantillon(niveaux[lf], u / sf, v / sf, echant2, 0);
        couleurFlou[o] = echant2[0]; couleurFlou[o + 1] = echant2[1]; couleurFlou[o + 2] = echant2[2];
        alpha[i] = Math.max(alpha[i] * (1 - a), a);
        if (a > 0.5) panIdx[i] = p;
        if (pan.chantier) chantier[i] = 1;
      }
    }
  }

  dessinerLucarnes(pans, tuile, tex, colorisId, couleur, alpha, W, H);

  // lumière : luminance basse fréquence de la photo d'origine, pan par pan
  const L = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) L[i] = 0.299 * src[i * 4] + 0.587 * src[i * 4 + 1] + 0.114 * src[i * 4 + 2];
  const ratio = new Float32Array(W * H).fill(-1);
  const relief = new Float32Array(W * H).fill(1);
  const sigmaRelief = Math.max(3, Math.max(W, H) / 120);
  // lumière d'un pan : seulement les grands dégradés (soleil, ombre portée), pas les coulures ni la mousse de l'ancien toit
  const sigma = Math.max(10, Math.max(W, H) / 30);
  let lumToit = 0, nToit = 0;
  const valsL = [];
  for (let p = 0; p < pans.length; p++) {
    // en chantier, la luminosité de la photo est celle des liteaux, des tuiles déposées ou empilées :
    // pas la lumière du toit. Le versant reste d'un éclairage uniforme.
    if (pans[p].chantier) continue;
    const mk = new Float32Array(W * H);
    let n = 0;
    for (let i = 0; i < W * H; i++) if (panIdx[i] === p) { mk[i] = 1; n++; }
    if (!n) continue;
    // les pixels très sombres ou très clairs (joues de lucarne, mousse, reflets) ne comptent pas
    // dans la lumière du toit : on garde les dégradés, pas les taches
    const echL = [];
    for (let i = 0; i < W * H; i += 5) if (mk[i]) echL.push(L[i]);
    const medL = mediane(echL) || 1;
    for (let i = 0; i < W * H; i++) if (mk[i] && (L[i] < medL * 0.7 || L[i] > medL * 1.4)) mk[i] = 0;
    // le bord du pan (rive, égout, solin) n'est pas la lumière du toit : sans cela, une bande d'ombre le long des rives
    {
      const pm = new Float32Array(W * H);
      for (let i = 0; i < W * H; i++) if (panIdx[i] === p) pm[i] = 1;
      const e = flou(pm, W, H, sigma * 0.25);
      let reste = 0;
      for (let i = 0; i < W * H; i++) if (mk[i] && e[i] > 0.97) reste++;
      if (reste > n * 0.2) for (let i = 0; i < W * H; i++) if (e[i] <= 0.97) mk[i] = 0;
    }
    const Lm = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) Lm[i] = L[i] * mk[i];
    const num = flou(Lm, W, H, sigma), den = flou(mk, W, H, sigma);
    {
      // relief : clair-obscur des tuiles en place (rangs, ondes, joints), sans les grandes taches (mousse)
      const mkR = new Float32Array(W * H), LmR = new Float32Array(W * H);
      for (let i = 0; i < W * H; i++) if (panIdx[i] === p) { mkR[i] = 1; LmR[i] = L[i]; }
      const nR = flou(LmR, W, H, sigmaRelief), dR = flou(mkR, W, H, sigmaRelief);
      for (let i = 0; i < W * H; i++) {
        if (alpha[i] > 0 && (panIdx[i] === p || (panIdx[i] === -1 && dR[i] > 0.05))) {
          const base = nR[i] / (dR[i] + 1e-4);
          relief[i] = Math.min(Math.max(L[i] / (base + 1), 0.25), 1.9);
        }
      }
    }
    for (let i = 0; i < W * H; i++) {
      if (mk[i] && i % 7 === 0) valsL.push(num[i] / (den[i] + 1e-4));
      if (alpha[i] > 0 && (panIdx[i] === p || (panIdx[i] === -1 && den[i] > 0.05))) ratio[i] = num[i] / (den[i] + 1e-4);
      if (mk[i]) { lumToit += L[i]; nToit++; }
    }
  }
  // une seule référence pour tout le toit : un pan à l'ombre reste à l'ombre, et deux morceaux
  // du même pan (de part et d'autre d'une cheminée) gardent la même teinte
  const refL = mediane(valsL) || 1;
  for (let i = 0; i < W * H; i++) ratio[i] = ratio[i] < 0 ? 1 : Math.min(Math.max(ratio[i] / refL, 0.45), 1.35);
  // coloris gris (ardoise, anthracite…) : les photos fabricant ont souvent une dominante (ciel, herbe) qui
  // donnerait un toit vert ou bleu ; on garde un gris presque neutre
  if (/ardois|anthrac|noir|gris|graphit|schiste|ardoise/i.test(`${tuile.coloris || ''} ${colorisId}`)) {
    for (const buf of [couleur, couleurFlou]) {
      for (let o = 0; o < buf.length; o += 3) {
        const m = (buf[o] + buf[o + 1] + buf[o + 2]) / 3;
        buf[o] = m + (buf[o] - m) * 0.25; buf[o + 1] = m + (buf[o + 1] - m) * 0.25; buf[o + 2] = m + (buf[o + 2] - m) * 0.25 + 0.012 * m;
      }
    }
  }
  // rendu « relief » : la lumière et le dessin des tuiles viennent de la photo ; la couleur de la nouvelle tuile
  // doit donc être unie. Les taches claires / sombres de la texture fabricant, posées sans être calées sur les
  // vraies tuiles, faisaient des marbrures et des bandes d'ombre : on n'en garde qu'une légère nuance de teinte.
  {
    let mr = 0, mg = 0, mb = 0, n = 0;
    for (let i = 0; i < W * H; i++) if (alpha[i] > 0.5) { mr += couleurFlou[i * 3]; mg += couleurFlou[i * 3 + 1]; mb += couleurFlou[i * 3 + 2]; n++; }
    if (n) {
      mr /= n; mg /= n; mb /= n;
      for (let i = 0; i < W * H; i++) {
        if (alpha[i] <= 0) continue;
        const o = i * 3;
        const dr = couleurFlou[o] - mr, dg = couleurFlou[o + 1] - mg, db = couleurFlou[o + 2] - mb;
        const dl = (dr + dg + db) / 3;
        couleurFlou[o] = mr + (dr - dl) * 0.3; couleurFlou[o + 1] = mg + (dg - dl) * 0.3; couleurFlou[o + 2] = mb + (db - dl) * 0.3;
      }
    }
  }
  const [tr, tg, tb] = tex.moyenne;
  const lumTex = 0.299 * tr + 0.587 * tg + 0.114 * tb;
  const lumPhoto = nToit ? lumToit / nToit : lumTex;
  // exposition automatique : à mi-chemin (géométrique) entre la photo fabricant et la photo du toit
  const expoAuto = Math.min(Math.max(Math.sqrt(lumPhoto / lumTex), 0.55), 1.1);

  return { W, H, src, couleur, couleurFlou, relief, alpha, ratio, expoAuto, chantier, seed: hash(colorisId) };
}

// Compose le rendu final avec les réglages { exposition, saturation, lumiere } (1 = neutre)
// mode « relief » (par défaut) : couleur et nuances de la nouvelle tuile sur le relief des tuiles en place (très réaliste,
// la forme reste celle d'aujourd'hui) ; mode « pose » : la nouvelle tuile dessinée rang par rang (change aussi la forme)
export function composer(calques, reglages, cible) {
  const { W, H, src, alpha, ratio, expoAuto } = calques;
  const pose = reglages.mode === 'pose';
  const { couleur: couleurPose, couleurFlou, chantier } = calques;
  const relief = calques.relief;
  const expo = expoAuto * (reglages.exposition ?? 1);
  const sat = reglages.saturation ?? 0.9;
  const force = reglages.lumiere ?? 1;
  cible.width = W; cible.height = H;
  const ctx = cible.getContext('2d');
  const out = ctx.createImageData(W, H);
  const d = out.data;
  const rand = rng(calques.seed);
  for (let i = 0; i < W * H; i++) {
    const o = i * 4, a = alpha[i];
    if (a <= 0) {
      d[o] = src[o]; d[o + 1] = src[o + 1]; d[o + 2] = src[o + 2]; d[o + 3] = 255;
      continue;
    }
    const dessine = pose || (chantier && chantier[i]);
    const couleur = dessine ? couleurPose : couleurFlou;
    const k = Math.pow(ratio[i], force) * expo * (dessine ? 1 : Math.pow(relief[i], 1.15));
    let r = couleur[i * 3] * k, g = couleur[i * 3 + 1] * k, b = couleur[i * 3 + 2] * k;
    const gr = (r + g + b) / 3;
    const bruit = (rand() - 0.5) * 4;
    r = gr + (r - gr) * sat + bruit; g = gr + (g - gr) * sat + bruit; b = gr + (b - gr) * sat + bruit;
    d[o] = src[o] * (1 - a) + r * a;
    d[o + 1] = src[o + 1] * (1 - a) + g * a;
    d[o + 2] = src[o + 2] * (1 - a) + b * a;
    d[o + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  return cible;
}

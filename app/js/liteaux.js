// Toit en chantier : des liteaux clairs, en lignes bien parallèles, sur un écran de sous-toiture. La carte « toit », apprise
// sur des maisons finies, les reconnaît mal. On les ajoute d'après leur dessin : couleur du bois, et traits qui vont tous
// dans le même sens (ce qui écarte les arbres, l'herbe et les murs de briques).

import { ajuster, normale } from './versants.js';

// carte : 256 × 256 (la photo réduite, calée en haut à gauche) ; labImage : couleurs Lab d'une image
export function ajouterLiteaux(photo, carte, labImage) {
  const s = Math.min(1, 1000 / Math.max(photo.width, photo.height)), w = Math.round(photo.width * s), h = Math.round(photo.height * s), n = w * h, g = Math.max(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const cx = c.getContext('2d', { willReadFrequently: true }); cx.imageSmoothingQuality = 'high'; cx.drawImage(photo, 0, 0, w, h);
  const z = marquer(labImage(cx.getImageData(0, 0, w, h).data, n), carte, w, h, g); if (!z) return carte;
  const out = Float32Array.from(carte), k = 256 / g, plein = new Float32Array(65536), tout = new Float32Array(65536);
  for (let i = 0; i < n; i++) { const j = Math.min(255, (((i / w) | 0) * k) | 0) * 256 + Math.min(255, ((i % w) * k) | 0); tout[j]++; plein[j] += z[i]; }
  for (let j = 0; j < 65536; j++) if (tout[j] && plein[j] > 0.5 * tout[j]) out[j] = Math.max(out[j], 0.95);
  // la carte les voyait déjà presque tous : on la garde telle quelle
  let vus = 0, tous = 0; for (let j = 0; j < 65536; j++) if (tout[j] && plein[j] > 0.5 * tout[j]) { tous++; if (carte[j] > 0.5) vus++; }
  if (globalThis.DEBUG_AFFINAGE) console.error('liteaux', tous, 'déjà vus', vus);
  const sortie = vus > 0.7 * tous ? Float32Array.from(carte) : out; sortie.liteaux = { z, w, h };
  return sortie;
}

// Pixels de liteaux à la taille W × H, un peu étalés (l'écran entre deux liteaux en fait partie), ou null
export function pixelsLiteaux(carte, W, H) {
  const l = carte.liteaux; if (!l) return null; const m = etaler(l.z, l.w, l.h, 2, 1), o = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) { const v = Math.min(l.h - 1, (y * l.h / H) | 0) * l.w; for (let x = 0; x < W; x++) o[y * W + x] = m[v + Math.min(l.w - 1, (x * l.w / W) | 0)]; }
  return o;
}

// Pixels de liteaux, ou null
export function marquer(lab, carte, w, h, g) {
  const n = w * h, k = Math.max(1, Math.round(g * 0.003)), q = 3 * k + 1, a = new Float32Array(n), b = new Float32Array(n), xx = new Float32Array(n), yy = new Float32Array(n), xy = new Float32Array(n);
  for (let i = 0; i < n; i++) { a[i] = lab[i * 3 + 1]; b[i] = lab[i * 3 + 2]; }
  const L = (x, y) => lab[(Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 3];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = L(x + 1, y - 1) + 2 * L(x + 1, y) + L(x + 1, y + 1) - L(x - 1, y - 1) - 2 * L(x - 1, y) - L(x - 1, y + 1), gy = L(x - 1, y + 1) + 2 * L(x, y + 1) + L(x + 1, y + 1) - L(x - 1, y - 1) - 2 * L(x, y - 1) - L(x + 1, y - 1), i = y * w + x;
    xx[i] = gx * gx; yy[i] = gy * gy; xy[i] = gx * gy;
  }
  const am = moyenne(a, w, h, k), bm = moyenne(b, w, h, k), A = moyenne(xx, w, h, q), B = moyenne(yy, w, h, q), D = moyenne(xy, w, h, q);
  // photo jaunie : le bois doit être franchement plus jaune que le reste
  const jaune = Float32Array.from({ length: 2000 }, (_, i) => b[Math.floor(i * n / 2000)]).sort()[1000], net = Math.max(26, jaune + 15);
  const fort = new Uint8Array(n), clair = new Uint8Array(n); let bois = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const F = A[i] + B[i], sens = Math.hypot(A[i] - B[i], 2 * D[i]) / (F + 1e-3), t = Math.atan2(bm[i], am[i]) * 180 / Math.PI;
    fort[i] = bm[i] > net && t > 74 && t < 102 && sens > 0.7 && F > 600 ? 1 : 0;
    // le bois lui-même, au pixel : un jaune franc par rapport à sa clarté (un mur crème est bien plus pâle)
    clair[i] = b[i] > 9 && b[i] > 0.36 * lab[i * 3] && Math.abs(Math.atan2(b[i], a[i]) * 180 / Math.PI - 86) < 20 && (fort[i] || (sens > 0.4 && F > 200)) ? 1 : 0;
    A[i] = sens;
  }
  // entre deux liteaux, l'écran fait partie du toit : on referme, on ôte les miettes, on referme plus large
  for (const [r, v] of [[k + 1, 1], [k + 1, 0], [k, 0], [k, 1], [2 * k + 1, 1], [2 * k + 1, 0]]) bois = etaler(r === k + 1 && v ? clair : bois, w, h, r, v);
  const vu = new Uint8Array(n), garde = new Uint8Array(n), zones = [], R = 256 / g;
  const surCarte = (i) => carte[Math.min(255, (((i / w) | 0) * R) | 0) * 256 + Math.min(255, ((i % w) * R) | 0)];
  for (let s = 0; s < n; s++) {
    if (!bois[s] || vu[s]) continue; const pile = [s], z = []; vu[s] = 1; const sens = []; let toit = 0;
    while (pile.length) {
      const i = pile.pop(), x = i % w, y = (i / w) | 0; z.push(i); if (fort[i]) sens.push(A[i]); if (surCarte(i) > 0.6) toit++;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && bois[j] && !vu[j]) { vu[j] = 1; pile.push(j); }
    }
    sens.sort((p, q) => p - q); zones.push({ z, toit, sur: sens.length > 0.002 * n && sens.length > 0.15 * z.length && sens[sens.length >> 1] > 0.78 && toit > 0.12 * z.length });
  }
  // une partie au moins est déjà sur la carte : c'est bien le toit de la maison
  if (!zones.some((z) => z.sur)) return null;
  // les liteaux à l'ombre, moins francs, comptent s'ils prolongent un toit déjà vu
  for (const { z, toit, sur } of zones) if (sur || (z.length > 0.002 * n && toit > 0.25 * z.length)) for (const i of z) garde[i] = 1;
  // et les petits morceaux tout près (coupés par un poteau, une échelle, une pile de tuiles)
  const pres = etaler(garde, w, h, Math.round(0.012 * g), 1);
  for (const { z, toit } of zones) if (toit > 0.05 * z.length && z.length > 0.0002 * n && z.length < 0.01 * n && z.some((i) => pres[i])) for (const i of z) garde[i] = 1;
  return garde;
}

function moyenne(v, w, h, r) {
  const t = new Float32Array(v.length), o = new Float32Array(v.length), m = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) { let s = 0; const l = y * w; for (let x = -r; x <= r; x++) s += v[l + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { t[l + x] = s * m; s += v[l + Math.min(w - 1, x + r + 1)] - v[l + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { o[y * w + x] = s * m; s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
  return o;
}

// Un échafaudage ou une échelle devant le toit coupe la profondeur en morceaux qui ne sont pas de vrais versants. Sur un
// même versant, tous les liteaux et tous les rangs fuient vers un même point : on recolle les morceaux d'après ce point.
// V : versants de la profondeur ; lab : couleurs de la photo ; dans : pixels du toit → V avec ses nouveaux versants, ou null
export function recollerVersants(V, lab, dans, liteaux, W, H) {
  const L = (i) => lab[i * 3], { w, h, g, plans, cam } = V, K = plans.length, n = w * h, xx = new Float32Array(n), yy = new Float32Array(n), xy = new Float32Array(n), nb = new Float32Array(n), bois = new Float32Array(n);
  for (let y = 1; y < H - 1; y++) { const v = Math.floor((y - g.y0) / g.e); if (v < 0 || v >= h) continue; for (let x = 1; x < W - 1; x++) {
    const i = y * W + x, u = Math.floor((x - g.x0) / g.e); if (u < 0 || u >= w || !dans[i]) continue;
    const gx = L(i + 1) - L(i - 1) + 0.5 * (L(i + 1 - W) - L(i - 1 - W) + L(i + 1 + W) - L(i - 1 + W)), gy = L(i + W) - L(i - W) + 0.5 * (L(i + W - 1) - L(i - W - 1) + L(i + W + 1) - L(i - W + 1)), c = v * w + u;
    xx[c] += gx * gx; yy[c] += gy * gy; xy[c] += gx * gy; nb[c]++; if (liteaux[i]) bois[c]++;
  } }
  const A = moyenne(xx, w, h, 1), B = moyenne(yy, w, h, 1), D = moyenne(xy, w, h, 1), plein = 0.4 * g.e * g.e, pts = [];
  for (let c = 0; c < n; c++) {
    const F = A[c] + B[c]; if (nb[c] < plein || F < 1 || Math.hypot(A[c] - B[c], 2 * D[c]) < 0.55 * F) continue;
    const t = 0.5 * Math.atan2(2 * D[c], A[c] - B[c]) + Math.PI / 2; pts.push([c % w, (c / w) | 0, Math.cos(t), Math.sin(t), c]);
  }
  if (pts.length < 200) return null;
  // écart (sinus) entre le trait d'une case et la direction du point de fuite v
  const ecart = (v, p) => { const a = v[0] - v[2] * p[0], b = v[1] - v[2] * p[1]; return Math.abs(a * p[3] - b * p[2]) / (Math.hypot(a, b) || 1e-9); };
  const droite = (p) => [-p[3], p[2], p[3] * p[0] - p[2] * p[1]], fuites = [];
  let reste = pts, graine = 7; const hasard = (k) => { graine = (graine * 16807) % 2147483647; return graine % k; };
  while (fuites.length < 3 && reste.length > 0.12 * pts.length) {
    const essai = reste.length > 700 ? reste.filter((_, i) => i % Math.ceil(reste.length / 700) === 0) : reste; let best = null;
    for (let t = 0; t < 500; t++) {
      const a = droite(essai[hasard(essai.length)]), b = droite(essai[hasard(essai.length)]), v = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], m = Math.hypot(v[0], v[1], v[2] * w); if (m < 1e-6) continue;
      let s = 0; for (const p of essai) { const e = ecart(v, p); if (e < 0.06) s += 1 - e / 0.06; }
      if (!best || s > best.s) best = { s, v: v.map((q) => q / m) };
    }
    if (!best) break;
    const pris = reste.filter((p) => ecart(best.v, p) < 0.06); if (pris.length < 0.12 * pts.length) break;
    fuites.push(best.v); reste = reste.filter((p) => ecart(best.v, p) >= 0.1);
  }
  const J = fuites.length; if (!J || J >= K) return null;
  // chaque case au point de fuite qui explique le mieux les traits alentour
  const cout = fuites.map(() => new Float32Array(n)); for (const p of pts) fuites.forEach((v, j) => { cout[j][p[4]] = Math.min(0.12, ecart(v, p)) - 0.12; });
  const doux = cout.map((c) => moyenne(moyenne(c, w, h, 3), w, h, 2)), groupe = new Int8Array(n).fill(-1);
  for (let c = 0; c < n; c++) { if (!(V.lab[c] >= 0 && V.lab[c] < K) && bois[c] < 0.5 * Math.max(nb[c], 1)) continue; let m = -1e-4; for (let j = 0; j < J; j++) if (doux[j][c] < m) { m = doux[j][c]; groupe[c] = j; } }
  // plan de chaque groupe : celui de la profondeur qui y tient le plus de place, recalé sur toutes ses cases
  const neufs = fuites.map((_, j) => {
    const parP = new Int32Array(K), z = []; for (let c = 0; c < n; c++) if (groupe[c] === j) { z.push(c); if (V.lab[c] >= 0 && V.lab[c] < K) parP[V.lab[c]]++; }
    if (z.length < 60) return null;
    let p = plans[parP.indexOf(Math.max(...parP))].p; const tau = 0.03 * z.reduce((t, c) => t + V.D[c], 0) / z.length;
    for (let it = 0; it < 15; it++) p = ajuster(V.D, w, z, p, tau) || p;
    return { p, z, n: normale(p, cam) };
  });
  if (neufs.some((x) => !x)) return null;
  const cases = new Int8Array(n); for (let c = 0; c < n; c++) cases[c] = groupe[c] >= 0 ? groupe[c] : V.lab[c] >= K ? V.lab[c] - K + J : -1;
  if (globalThis.DEBUG_AFFINAGE) console.error('liteaux recollés', K, '→', J, neufs.map((x) => x.z.length + ':' + x.n.map((v) => v.toFixed(2)).join('/')).join(' '));
  return { ...V, plans: neufs, lab: cases };
}

// Étale les pixels de valeur v de r pixels dans les quatre sens
function etaler(M, w, h, r, v) {
  const f = moyenne(Float32Array.from(M, (x) => (x === v ? 1 : 0)), w, h, r), o = new Uint8Array(M.length);
  for (let i = 0; i < o.length; i++) o[i] = f[i] > 1e-4 ? v : 1 - v; return o;
}

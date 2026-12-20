import { compterTuiles } from './echelle.js';

// Détection automatique d'une face de toit à partir d'un point touché sur la photo.

let worker = null, n = 0;
const attentes = new Map();
function appel(msg, transfert = []) {
  if (!worker) {
    worker = new Worker(new URL('./detection-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const p = attentes.get(e.data.id);
      if (!p) return;
      attentes.delete(e.data.id);
      e.data.ok ? p.resolve(e.data) : p.reject(new Error(e.data.erreur));
    };
    worker.onerror = (e) => {
      for (const p of attentes.values()) p.reject(new Error(e.message || 'Détection indisponible'));
      attentes.clear();
      worker = null;
    };
  }
  const id = ++n;
  return new Promise((resolve, reject) => {
    attentes.set(id, { resolve, reject });
    worker.postMessage({ ...msg, id }, transfert);
  });
}

let cleEncodee = null;
// Analyse de la photo (lente : quelques secondes, une seule fois par photo)
export async function analyser(photo, cle) {
  if (cleEncodee === cle) return;
  const s = 1024 / Math.max(photo.width, photo.height);
  const w = Math.round(photo.width * s), h = Math.round(photo.height * s);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const cx = c.getContext('2d');
  cx.imageSmoothingQuality = 'high';
  cx.drawImage(photo, 0, 0, w, h);
  const pixels = cx.getImageData(0, 0, w, h).data;
  await appel({ type: 'encoder', cle, pixels, w, h }, [pixels.buffer]);
  cleEncodee = cle;
}

// Masques proposés pour des points [x, y, 1 = dedans | 0 = dehors] (coordonnées photo)
export async function segmenter(photo, points) {
  const W = photo.width, H = photo.height;
  const s = 1024 / Math.max(W, H);
  const r = await appel({ type: 'decoder', points: points.map(([x, y, l]) => [x * s, y * s, l]) });
  const res = [];
  const k = s / 4; // photo -> grille 256
  for (let m = 0; m < 3; m++) {
    const base = m * 256 * 256;
    const d = r.masques;
    const masque = new Uint8Array(W * H);
    let aire = 0;
    for (let y = 0; y < H; y++) {
      const v = Math.min(Math.max((y + 0.5) * k - 0.5, 0), 254.999);
      const y0 = v | 0, fy = v - y0;
      for (let x = 0; x < W; x++) {
        const u = Math.min(Math.max((x + 0.5) * k - 0.5, 0), 254.999);
        const x0 = u | 0, fx = u - x0;
        const i = base + y0 * 256 + x0;
        const a = d[i] + (d[i + 1] - d[i]) * fx;
        const b = d[i + 256] + (d[i + 257] - d[i + 256]) * fx;
        if (a + (b - a) * fy > 0) { masque[y * W + x] = 1; aire++; }
      }
    }
    res.push({ masque, aire, score: r.scores[m] });
  }
  return res;
}

// Garde la partie du masque qui contient le point, bouche les petits trous (bruit)
export function nettoyer(masque, W, H, px, py) {
  const out = new Uint8Array(W * H);
  const pile = new Int32Array(W * H);
  let start = Math.round(py) * W + Math.round(px);
  if (!masque[start]) {
    // point juste à côté du masque : prendre le pixel du masque le plus proche
    let best = -1, bd = Infinity;
    for (let y = Math.max(0, py - 40 | 0); y < Math.min(H, py + 40); y++)
      for (let x = Math.max(0, px - 40 | 0); x < Math.min(W, px + 40); x++)
        if (masque[y * W + x]) { const dd = (x - px) ** 2 + (y - py) ** 2; if (dd < bd) { bd = dd; best = y * W + x; } }
    if (best < 0) return null;
    start = best;
  }
  let sp = 0; pile[sp++] = start; out[start] = 1;
  while (sp) {
    const i = pile[--sp], x = i % W, y = (i / W) | 0;
    if (x > 0 && masque[i - 1] && !out[i - 1]) { out[i - 1] = 1; pile[sp++] = i - 1; }
    if (x < W - 1 && masque[i + 1] && !out[i + 1]) { out[i + 1] = 1; pile[sp++] = i + 1; }
    if (y > 0 && masque[i - W] && !out[i - W]) { out[i - W] = 1; pile[sp++] = i - W; }
    if (y < H - 1 && masque[i + W] && !out[i + W]) { out[i + W] = 1; pile[sp++] = i + W; }
  }
  // trous : zones vides non reliées au bord ; les petites sont bouchées
  const vu = new Uint8Array(W * H);
  const seuil = W * H * 0.0015;
  for (let s0 = 0; s0 < W * H; s0++) {
    if (out[s0] || vu[s0]) continue;
    let sp2 = 0, bord = false;
    const zone = [];
    pile[sp2++] = s0; vu[s0] = 1;
    while (sp2) {
      const i = pile[--sp2], x = i % W, y = (i / W) | 0;
      zone.push(i);
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) bord = true;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
        if (j >= 0 && !out[j] && !vu[j]) { vu[j] = 1; pile[sp2++] = j; }
      }
    }
    if (!bord && zone.length < seuil) for (const i of zone) out[i] = 1;
  }
  return out;
}

export const aire = (m) => { let a = 0; for (let i = 0; i < m.length; i++) a += m[i]; return a; };

// ---------- recherche d'une face de toit ----------
function masqueCiel(pix, W, H) {
  const semble = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const r = pix[i * 4], g = pix[i * 4 + 1], b = pix[i * 4 + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    semble[i] = (b > r + 15 && b >= g && mx > 130) || (mx > 175 && mx - mn < 40) ? 1 : 0;
  }
  const ciel = new Uint8Array(W * H), pile = new Int32Array(W * H);
  let sp = 0;
  for (let x = 0; x < W; x++) if (semble[x]) { ciel[x] = 1; pile[sp++] = x; }
  while (sp) {
    const i = pile[--sp], x = i % W;
    for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
      if (j >= 0 && j < W * H && semble[j] && !ciel[j]) { ciel[j] = 1; pile[sp++] = j; }
    }
  }
  return ciel;
}

function evaluateur(photo) {
  const W = photo.width, H = photo.height;
  const pix = photo.getContext('2d').getImageData(0, 0, W, H).data;
  const ciel = masqueCiel(pix, W, H);
  // touche le haut de la photo (ciel) ou une grande partie du bas (sol, façade) : pas un toit
  const bords = (m) => {
    let haut = 0, bas = 0;
    for (let i = 0; i < W; i++) { haut += m[i]; bas += m[(H - 1) * W + i]; }
    return { haut: haut / W, bas: bas / W };
  };
  // part de ciel et de blanc/gris très clair (façade) dans le contour
  const couleurs = (m) => {
    let n = 0, c = 0, blanc = 0;
    for (let i = 0; i < W * H; i += 7) {
      if (!m[i]) continue;
      n++;
      if (ciel[i]) { c++; continue; }
      const r = pix[i * 4], g = pix[i * 4 + 1], bl = pix[i * 4 + 2];
      const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl);
      if (mx > 200 && mx - mn < 40) blanc++;
    }
    return { ciel: c / (n || 1), blanc: blanc / (n || 1) };
  };
  return { bords, couleurs, pix, ciel };
}

// Mesures d'un contour et probabilité que ce soit une face de toit (et pas un mur, une façade, un arbre).
// Modèle appris sur le banc d'essai (photos de chantiers) : régression logistique.
export function mesuresContour(photo, m, ev = evaluateur(photo)) {
  const W = photo.width, H = photo.height, d = ev.pix;
  const lum = (i) => 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  let n = 0, sL = 0, sS = 0, gv = 0, gh = 0, gt = 0, bas = 0, cielHaut = 0, nHaut = 0, x0 = W, x1 = 0, y0 = H, y1 = 0, veg = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (!m[i]) continue;
    n++;
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const L = lum(i);
    sL += L; sS += mx ? (mx - mn) / mx : 0;
    if (g > r + 8 && g >= b) veg++;
    const gx = lum(i + 1) - lum(i - 1), gy = lum(i + W) - lum(i - W);
    const ax = Math.abs(gx), ay = Math.abs(gy), mag = ax + ay;
    if (mag > 20) { gt += mag; if (ax > 2 * ay) gv += mag; if (ay > 2 * ax) gh += mag; }
    if (y > H * 0.9) bas++;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (!m[i - W]) {
      const j = Math.max(0, y - Math.round(H * 0.02)) * W + x;
      const rr = d[j * 4], gg = d[j * 4 + 1], bb = d[j * 4 + 2], M = Math.max(rr, gg, bb), N = Math.min(rr, gg, bb);
      nHaut++;
      if ((bb > rr + 15 && M > 120) || (M > 170 && M - N < 35)) cielHaut++;
    }
  }
  if (!n) return { proba: 0 };
  const f = { vert: gv / (gt || 1), horiz: gh / (gt || 1), bas: bas / n, cielHaut: cielHaut / (nHaut || 1), haut: y0 / H, basY: y1 / H,
    plein: n / ((x1 - x0 + 1) * (y1 - y0 + 1)), L: sL / n / 255, S: sS / n, vegetal: veg / n };
  // texture : rangs et colonnes de tuiles (une brique est bien plus large que haute, une tuile à peu près carrée)
  try {
    const geo = coinsDepuisMasque(m, W, H);
    const t = geo && compterTuiles(photo, geo, m);
    f.forceRangs = t ? t.forceRangs : 0;
    f.forceCols = t && t.forceColonnes ? t.forceColonnes : 0;
    f.rapport = t && t.pxColonne ? Math.min(6, t.pxColonne / t.pxRang) : 0;
    f.nRangs = t ? Math.min(80, t.rangs) / 80 : 0;
    f.lr = f.rapport > 0 ? Math.log(f.rapport / 1.3) : 0;
    f.lr2 = f.rapport > 0 ? f.lr * f.lr : 1.5;
  } catch (e) { f.forceRangs = f.forceCols = f.rapport = f.nRangs = f.lr = 0; f.lr2 = 1.5; }
  const z = MODELE_TOIT.biais + Object.entries(MODELE_TOIT.poids).reduce((a, [k, w]) => a + w * (f[k] || 0), 0);
  return { ...f, proba: 1 / (1 + Math.exp(-z)) };
}
// Appris sur 286 contours étiquetés à la main (51 photos : chantiers, photos de Gabriel, maisons belges), voir outils/banc
const MODELE_TOIT = { biais: 2.711, poids: { vert: -3.586, horiz: 0.754, bas: -0.126, cielHaut: 1.694, haut: -1.981, basY: -3.874, plein: -3.647, L: 0.553, S: 0.56,
  vegetal: -1.903, forceRangs: 2.058, forceCols: 2.88, nRangs: -0.128, lr: 0.693, lr2: -0.24 } };

async function candidats(photo, px, py, ev) {
  const W = photo.width, H = photo.height, total = W * H;
  const props = await segmenter(photo, [[px, py, 1]]);
  const l = [];
  for (const pr of props) {
    const m = nettoyer(pr.masque, W, H, px, py);
    if (!m) continue;
    const a = aire(m);
    if (a < total * 0.01 || a > total * 0.85) continue;
    if (l.some((c) => Math.abs(c.aire - a) < a * 0.02)) continue;
    const b = ev.bords(m);
    const c = ev.couleurs(m);
    l.push({ masque: m, aire: a, score: pr.score,
      plausible: b.haut < 0.05 && b.bas < 0.3 && c.ciel < 0.25 && c.blanc < 0.25 && a > total * 0.03 && a < total * 0.5 });
  }
  return l;
}

// Contours proposés pour une face touchée en (x, y), du plus petit au plus grand ; liste.choisi = index conseillé
export async function chercherFace(photo, x, y) {
  const total = photo.width * photo.height;
  const liste = await candidats(photo, x, y, evaluateur(photo));
  liste.sort((a, b) => a.aire - b.aire);
  // par défaut : le plus petit contour qui fait au moins 3 % de la photo (la face du toit, pas toute la maison)
  liste.choisi = Math.max(0, liste.findIndex((l) => l.aire > total * 0.03));
  return liste;
}

// Sans point touché : plusieurs essais dans le haut de la photo, on garde le contour qui ressemble le plus à un toit
export async function chercherToitAuto(photo) {
  const W = photo.width, H = photo.height, total = W * H;
  const ev = evaluateur(photo);
  let meilleur = null;
  for (const [fx, fy] of [[0.5, 0.38], [0.5, 0.3], [0.5, 0.48], [0.35, 0.4], [0.65, 0.4], [0.5, 0.22]]) {
    const l = await candidats(photo, W * fx, H * fy, ev);
    for (const c of l) {
      if (!c.plausible) continue;
      // une face de toit plutôt qu'une maison entière : les grands contours sont pénalisés
      const note = c.score - 1.5 * (c.aire / total);
      if (!meilleur || note > meilleur.note) meilleur = { note, liste: l.filter((d) => d.plausible), c };
    }
  }
  if (!meilleur) return [];
  const liste = meilleur.liste.sort((a, b) => a.aire - b.aire);
  liste.choisi = liste.indexOf(meilleur.c);
  return liste;
}

// Toutes les faces visibles : on touche la photo en grille (sur une copie réduite, plus rapide), on garde
// les contours qui ressemblent à une face de toit, des plus petits aux plus grands, sans recouvrement,
// puis on refait chaque contour en pleine résolution. Renvoie [{ masque, aire, point, proba }].
export async function chercherToutesFaces(photo, progression) {
  const W = photo.width, H = photo.height, total = W * H;
  const s = Math.min(1, 480 / Math.max(W, H));
  const petit = document.createElement('canvas');
  petit.width = Math.round(W * s); petit.height = Math.round(H * s);
  petit.getContext('2d').drawImage(photo, 0, 0, petit.width, petit.height);
  const w = petit.width, h = petit.height, totalP = w * h;
  const ev = evaluateur(petit);
  const cands = [];
  const xs = [0.1, 0.23, 0.36, 0.5, 0.64, 0.77, 0.9], ys = [0.14, 0.26, 0.38, 0.5, 0.62, 0.74];
  let k = 0;
  for (const fy of ys) for (const fx of xs) {
    progression?.(0.8 * ++k / (xs.length * ys.length));
    const px = fx * w, py = fy * h;
    const props = await segmenter(petit, [[px, py, 1]]);
    props.forEach((pr, idx) => {
      if (pr.score < 0.8) return;
      const m = nettoyer(pr.masque, w, h, px, py);
      if (!m) return;
      const a = aire(m);
      if (a < totalP * 0.015 || a > totalP * 0.55) return;
      if (cands.some((c) => Math.abs(c.aire - a) < a * 0.03 && recouvrement(c.masque, m) > 0.9 * a)) return;
      const bd = ev.bords(m), c = ev.couleurs(m);
      if (bd.haut > 0.35 || bd.bas > 0.3 || c.ciel > 0.15 || c.blanc > 0.3) return;
      cands.push({ masque: m, aire: a, point: [fx, fy], idx });
    });
  }
  cands.sort((p, q) => p.aire - q.aire);
  const prisP = new Uint8Array(w * h), choisis = [];
  for (const c of cands) {
    if (recouvrement(prisP, c.masque) > 0.25 * c.aire) continue;
    let a = 0;
    for (let i = 0; i < c.masque.length; i++) if (c.masque[i] && !prisP[i]) a++;
    if (a < totalP * 0.015) continue;
    for (let i = 0; i < c.masque.length; i++) if (c.masque[i]) prisP[i] = 1;
    choisis.push(c);
  }
  // pleine résolution
  const evG = evaluateur(photo);
  const pris = new Uint8Array(total), faces = [];
  for (const [n, c] of choisis.entries()) {
    progression?.(0.8 + 0.2 * (n + 1) / choisis.length);
    const px = c.point[0] * W, py = c.point[1] * H;
    const props = await segmenter(photo, [[px, py, 1]]);
    const m = nettoyer(props[c.idx].masque, W, H, px, py);
    if (!m) continue;
    for (let i = 0; i < total; i++) if (pris[i]) m[i] = 0;
    const a = aire(m);
    if (a < total * 0.015) continue;
    const mes = mesuresContour(photo, m, evG);
    for (let i = 0; i < total; i++) if (m[i]) pris[i] = 1;
    // étroit et haut (cheminée, bout de rive) : presque jamais une face à recouvrir
    let x0 = W, x1 = 0, y0 = H, y1 = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (m[y * W + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const etroit = x1 - x0 < W * 0.12 && y1 - y0 > 1.3 * (x1 - x0);
    faces.push({ masque: m, aire: a, point: [px, py], proba: etroit ? mes.proba * 0.3 : mes.proba, etroit, mesures: mes });
  }
  return faces;
}

function recouvrement(a, b) { let n = 0; for (let i = 0; i < a.length; i++) if (a[i] && b[i]) n++; return n; }

// Retire du masque d'une face la lucarne (cheminée, Velux) touchée en (x, y) ; false si rien trouvé
export async function enleverZone(photo, masquePan, x, y) {
  const W = photo.width, H = photo.height;
  const airePan = aire(masquePan);
  const props = await segmenter(photo, [[x, y, 1]]);
  let choix = null;
  for (const pr of props) {
    const m = nettoyer(pr.masque, W, H, x, y);
    if (!m) continue;
    const a = aire(m);
    if (a < W * H * 0.0005 || a > airePan * 0.35) continue;
    if (!choix || a > choix.aire) choix = { masque: m, aire: a };
  }
  if (!choix) return false;
  // on retire la lucarne, un peu élargie pour ne pas laisser de liseré
  const m = choix.masque, R = Math.max(2, Math.round(Math.max(W, H) / 400));
  for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
    if (!m[yy * W + xx]) continue;
    for (let dy = -R; dy <= R; dy += R) for (let dx = -R; dx <= R; dx += R) {
      const X = xx + dx, Y = yy + dy;
      if (X >= 0 && Y >= 0 && X < W && Y < H) masquePan[Y * W + X] = 0;
    }
  }
  return true;
}

// Enveloppe convexe réduite à 4 coins, rangés : haut gauche, haut droite, bas droite, bas gauche
export function coinsDepuisMasque(masque, W, H) {
  const pts = [];
  const pas = Math.max(1, Math.round(Math.max(W, H) / 800));
  for (let y = 0; y < H; y += pas) {
    let a = -1, b = -1;
    for (let x = 0; x < W; x++) if (masque[y * W + x]) { if (a < 0) a = x; b = x; }
    if (a >= 0) { pts.push([a, y]); pts.push([b, y]); }
  }
  if (pts.length < 6) return null;
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const croix = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const bas = [], haut = [];
  for (const p of pts) { while (bas.length >= 2 && croix(bas[bas.length - 2], bas[bas.length - 1], p) <= 0) bas.pop(); bas.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (haut.length >= 2 && croix(haut[haut.length - 2], haut[haut.length - 1], p) <= 0) haut.pop(); haut.push(p); }
  let hull = bas.slice(0, -1).concat(haut.slice(0, -1));
  // retire le sommet qui fait perdre le moins de surface, jusqu'à 4
  while (hull.length > 4) {
    let best = 0, bv = Infinity;
    for (let i = 0; i < hull.length; i++) {
      const a = hull[(i - 1 + hull.length) % hull.length], b = hull[i], c = hull[(i + 1) % hull.length];
      const v = Math.abs(croix(a, b, c));
      if (v < bv) { bv = v; best = i; }
    }
    hull.splice(best, 1);
  }
  if (hull.length < 3) return null;
  const tri = [...hull].sort((p, q) => p[1] - q[1]);
  const [h1, h2] = tri.slice(0, 2).sort((p, q) => p[0] - q[0]);
  const [b1, b2] = tri.slice(2).sort((p, q) => p[0] - q[0]);
  if (!b2) return null;
  const lh = Math.hypot(h2[0] - h1[0], h2[1] - h1[1]);
  const lb = Math.hypot(b2[0] - b1[0], b2[1] - b1[1]);
  if (lh < lb * 0.15) return { forme: 'triangle', coins: [[(h1[0] + h2[0]) / 2, (h1[1] + h2[1]) / 2], b2, b1] };
  return { forme: lh < lb * 0.85 ? 'trapeze' : 'rectangle', coins: [h1, h2, b2, b1] };
}

// Masque <-> image PNG (pour la sauvegarde du chantier)
export function masqueVersDataURL(masque, W, H) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const cx = c.getContext('2d');
  const im = cx.createImageData(W, H);
  for (let i = 0; i < W * H; i++) if (masque[i]) { const o = i * 4; im.data[o] = im.data[o + 1] = im.data[o + 2] = im.data[o + 3] = 255; }
  cx.putImageData(im, 0, 0);
  return c.toDataURL('image/png');
}

export async function dataURLVersMasque(url, W, H) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const cx = c.getContext('2d');
  cx.drawImage(img, 0, 0, W, H);
  const d = cx.getImageData(0, 0, W, H).data;
  const m = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) m[i] = d[i * 4 + 3] > 127 ? 1 : 0;
  return m;
}

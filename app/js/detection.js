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
// Appris sur 287 contours étiquetés à la main (51 photos : chantiers, photos de Gabriel, maisons belges), voir outils/banc
const MODELE_TOIT = { biais: 2.294, poids: { vert: -3.575, horiz: 1.077, bas: -0.149, cielHaut: 1.952, haut: -1.71, basY: -4.351, plein: -2.991, L: 0.945, S: 0.67,
  vegetal: -2.018, forceRangs: 2.511, forceCols: 2.144, nRangs: -0.498, lr: 0.224, lr2: 0.008 } };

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
  progression?.(0.9);
  await chercherVoisines(photo, faces, pris, evG);
  couperEgout(photo, faces, evG);
  progression?.(0.95);
  await affinerFaces(photo, faces, evG);
  return faces;
}

// Faces voisines : un pan étroit (pignon, retour, autre versant) passe souvent entre les points de la grille.
// On essaie des points juste au-delà du bord de chaque face retenue.
async function chercherVoisines(photo, faces, pris, evG) {
  const W = photo.width, H = photo.height, total = W * H;
  const pas = 0.035 * Math.max(W, H), essais = [];
  for (const f of faces.filter((f) => f.proba >= 0.5)) {
    let sx = 0, sy = 0, n = 0;
    for (let i = 0; i < total; i++) if (f.masque[i]) { sx += i % W; sy += (i / W) | 0; n++; }
    const cx = sx / n, cy = sy / n;
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * 2 * Math.PI, dx = Math.cos(a), dy = Math.sin(a);
      let r = 0, dernier = -1;
      for (; r < Math.max(W, H); r += 2) {
        const x = Math.round(cx + dx * r), y = Math.round(cy + dy * r);
        if (x < 0 || y < 0 || x >= W || y >= H) break;
        if (f.masque[y * W + x]) dernier = r;
      }
      if (dernier < 0) continue;
      for (const d of [pas, 2.5 * pas]) {
        const x = cx + dx * (dernier + d), y = cy + dy * (dernier + d);
        if (x < 2 || y < 2 || x >= W - 2 || y >= H - 2 || pris[Math.round(y) * W + Math.round(x)]) continue;
        if (essais.some(([ex, ey]) => Math.hypot(ex - x, ey - y) < pas)) continue;
        essais.push([x, y]);
      }
    }
  }
  essais.sort((p, q) => p[1] - q[1]);
  let faits = 0;
  for (const [x, y] of essais) {
    if (faits >= 20) break;
    if (pris[Math.round(y) * W + Math.round(x)]) continue;
    faits++;
    const props = await segmenter(photo, [[x, y, 1]]);
    let best = null;
    for (const pr of props) {
      if (pr.score < 0.8) continue;
      let m = nettoyer(pr.masque, W, H, x, y);
      if (!m) continue;
      for (let i = 0; i < total; i++) if (pris[i]) m[i] = 0;
      m = nettoyer(m, W, H, x, y);
      if (!m) continue;
      for (let i = 0; i < total; i++) if (pris[i]) m[i] = 0;
      const a = aire(m);
      if (a < total * 0.008 || a > total * 0.3) continue;
      const bd = evG.bords(m), c = evG.couleurs(m);
      if (bd.haut > 0.35 || bd.bas > 0.3 || c.ciel > 0.1 || c.blanc > 0.3) continue;
      const mes = mesuresContour(photo, m, evG);
      if (globalThis.DEBUG_AFFINAGE) console.error('voisine', Math.round(x), Math.round(y), (a / total).toFixed(3), mes.proba.toFixed(2));
      if (mes.proba >= 0.55 && (!best || mes.proba > best.mes.proba)) best = { m, a, mes };
    }
    if (!best) continue;
    for (let i = 0; i < total; i++) if (best.m[i]) pris[i] = 1;
    faces.push({ masque: best.m, aire: best.a, point: [x, y], proba: best.mes.proba, etroit: false, mesures: best.mes, voisine: true });
  }
}

// Une face qui passe par-dessus la gouttière (toit + mur en dessous, typique d'un chantier ou d'un enduit de la
// couleur des tuiles) : on la coupe à la ligne d'égout de la face principale, prolongée.
function couperEgout(photo, faces, evG) {
  const W = photo.width, H = photo.height, N = W * H;
  const sures = faces.filter((f) => f.proba >= 0.5);
  if (sures.length < 2) return;
  const principale = sures.reduce((a, f) => (f.aire * f.proba > a.aire * a.proba ? f : a));
  // bas de la face principale, colonne par colonne
  const xs = [], ys = [];
  let x0 = W, x1 = 0;
  for (let x = 0; x < W; x++) {
    for (let y = H - 1; y >= 0; y--) if (principale.masque[y * W + x]) { xs.push(x); ys.push(y); if (x < x0) x0 = x; if (x > x1) x1 = x; break; }
  }
  if (xs.length < W * 0.1) return;
  // droite ajustée sur le milieu (sans les bouts de rive), en écartant deux fois les points loin de la droite
  const garde = xs.map((x) => x > x0 + 0.1 * (x1 - x0) && x < x1 - 0.1 * (x1 - x0));
  let a = 0, b = 0;
  for (let passe = 0; passe < 3; passe++) {
    let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
    xs.forEach((x, k) => { if (!garde[k]) return; n++; sx += x; sy += ys[k]; sxx += x * x; sxy += x * ys[k]; });
    if (n < 10) return;
    a = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1); b = (sy - a * sx) / n;
    const res = xs.map((x, k) => Math.abs(ys[k] - (a * x + b)));
    const tri = res.filter((r, k) => garde[k]).sort((p, q) => p - q);
    const lim = Math.max(3, 2.5 * tri[tri.length >> 1]);
    xs.forEach((x, k) => { if (garde[k] && res[k] > lim) garde[k] = false; });
  }
  if (Math.abs(a) > 0.35) return; // égout trop penché : pas fiable
  faces.egout = { a, b, x0, x1 };
  const marge = 0.015 * H;
  let lab = null;
  for (const f of faces) {
    if (f === principale || f.proba < 0.3) continue;
    let dessus = 0, dessous = 0, fx0 = W, fx1 = 0;
    for (let i = 0; i < N; i++) {
      if (!f.masque[i]) continue;
      const x = i % W, y = (i / W) | 0;
      if (x < fx0) fx0 = x; if (x > fx1) fx1 = x;
      if (y > a * x + b + marge) dessous++; else dessus++;
    }
    // seulement une face voisine qui chevauche la ligne (pas un toit plus bas, garage, appentis)
    if (fx1 < x0 - 0.3 * W || fx0 > x1 + 0.3 * W) continue;
    if (dessous < 0.2 * f.aire || dessus < 0.2 * f.aire) continue;
    // seulement si le bas ne ressemble pas au haut (mur sous un toit, pas un pan qui descend plus bas)
    lab ||= labImage(evG.pix, N);
    const haut = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (f.masque[i] && ((i / W) | 0) <= a * (i % W) + b + marge) haut[i] = 1;
    const stH = statsTuiles(lab, haut);
    if (stH) {
      const d = [];
      for (let i = 0; i < N; i += 3) if (f.masque[i] && !haut[i]) d.push(distTuile(lab, i, stH));
      d.sort((p, q) => p - q);
      const dm = d[d.length >> 1] || 0;
      // texture : rangs de tuiles ou de liteaux = beaucoup de traits horizontaux ; un enduit est lisse
      const px = evG.pix, lum = (i) => px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11;
      let gH = 0, nH = 0, gB = 0, nB = 0;
      for (let i = W; i < N - W; i += 2) {
        if (!f.masque[i] || !f.masque[i + W] || !f.masque[i - W]) continue;
        const g = Math.abs(lum(i + W) - lum(i - W));
        if (haut[i]) { gH += g; nH++; } else { gB += g; nB++; }
      }
      const rapportTexture = nH && nB ? (gB / nB) / (gH / nH + 1e-3) : 1;
      if (globalThis.DEBUG_AFFINAGE) console.error('égout : bas comparé au haut', dm.toFixed(2), 'texture', rapportTexture.toFixed(2));
      if (dm < 1.5 && rapportTexture > 0.6) continue;
    }
    for (let i = 0; i < N; i++) {
      if (!f.masque[i]) continue;
      const x = i % W, y = (i / W) | 0;
      if (y > a * x + b + marge * 0.5) f.masque[i] = 0;
    }
    const zs = zones(f.masque, W, H, 1).sort((p, q) => q.pixels.length - p.pixels.length);
    f.masque.fill(0);
    if (zs.length) for (const i of zs[0].pixels) f.masque[i] = 1;
    f.aire = aire(f.masque);
    const ancien = f.proba;
    const mes = mesuresContour(photo, f.masque, evG);
    f.mesures = mes; f.proba = mes.proba;
    if (f.point && !f.masque[Math.round(f.point[1]) * W + Math.round(f.point[0])]) {
      const z = zs[0]; f.point = z ? pointInterieur(z, W, H) : f.point;
    }
    if (globalThis.DEBUG_AFFINAGE) console.error('coupe égout', dessus, dessous, ancien.toFixed(2), '→', f.proba.toFixed(2));
  }
}

// ---------- contours propres : bords, morceaux oubliés, fenêtres et lucarnes ----------
// Couleur Lab (approchée) de chaque pixel, pour comparer aux tuiles d'une face
function labImage(pix, n) {
  const lab = new Float32Array(n * 3);
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const lin = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const c = i / 255; lin[i] = c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92; }
  for (let i = 0; i < n; i++) {
    const r = lin[pix[i * 4]], g = lin[pix[i * 4 + 1]], b = lin[pix[i * 4 + 2]];
    const X = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), Y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), Z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
    lab[i * 3] = 116 * Y - 16; lab[i * 3 + 1] = 500 * (X - Y); lab[i * 3 + 2] = 200 * (Y - Z);
  }
  return lab;
}

// Couleur type des tuiles d'une face : médiane et écart (80e centile des distances)
function statsTuiles(lab, m) {
  const L = [], A = [], B = [];
  for (let i = 0; i < m.length; i += 3) if (m[i]) { L.push(lab[i * 3]); A.push(lab[i * 3 + 1]); B.push(lab[i * 3 + 2]); }
  if (L.length < 50) return null;
  const med = (t) => { t.sort((a, b) => a - b); return t[t.length >> 1]; };
  const c = [med(L), med(A), med(B)];
  const d = [];
  for (let k = 0; k < L.length; k++) d.push(Math.hypot((L[k] - c[0]) * 0.7, A[k] - c[1], B[k] - c[2]));
  d.sort((a, b) => a - b);
  const dab = [];
  for (let k = 0; k < L.length; k++) dab.push(Math.hypot(A[k] - c[1], B[k] - c[2]));
  dab.sort((a, b) => a - b);
  // deux couleurs bien séparées dans la face (chantier : tuiles + liteaux neufs, ou deux teintes de tuiles) :
  // on garde les deux, sinon tout ce qui est entre les deux (lucarne, cheminée) passerait pour « tuile »
  let amas = null;
  {
    const n = L.length, P = (k) => [L[k] * 0.7, A[k], B[k]];
    const ordre = [...Array(n).keys()].sort((p, q) => L[p] - L[q]);
    let m1 = P(ordre[Math.floor(n * 0.25)]), m2 = P(ordre[Math.floor(n * 0.75)]);
    const lab1 = new Uint8Array(n);
    for (let it = 0; it < 8; it++) {
      const s1 = [0, 0, 0], s2 = [0, 0, 0]; let n1 = 0, n2 = 0;
      for (let k = 0; k < n; k++) {
        const p = P(k);
        const d1 = Math.hypot(p[0] - m1[0], p[1] - m1[1], p[2] - m1[2]), d2 = Math.hypot(p[0] - m2[0], p[1] - m2[1], p[2] - m2[2]);
        lab1[k] = d1 <= d2 ? 1 : 0;
        if (lab1[k]) { n1++; s1[0] += p[0]; s1[1] += p[1]; s1[2] += p[2]; } else { n2++; s2[0] += p[0]; s2[1] += p[1]; s2[2] += p[2]; }
      }
      if (!n1 || !n2) break;
      m1 = s1.map((v) => v / n1); m2 = s2.map((v) => v / n2);
    }
    const parts = [1, 0].map((v) => {
      const idx = []; for (let k = 0; k < n; k++) if (lab1[k] === v) idx.push(k);
      if (idx.length < n * 0.2) return null;
      const cc = [med(idx.map((k) => L[k])), med(idx.map((k) => A[k])), med(idx.map((k) => B[k]))];
      const dd = idx.map((k) => Math.hypot((L[k] - cc[0]) * 0.7, A[k] - cc[1], B[k] - cc[2])).sort((p, q) => p - q);
      return { c: cc, s: Math.max(4, Math.min(dd[Math.floor(dd.length * 0.8)], 1.6 * dd[dd.length >> 1])) };
    });
    if (parts[0] && parts[1]) {
      const sep = Math.hypot((parts[0].c[0] - parts[1].c[0]) * 0.7, parts[0].c[1] - parts[1].c[1], parts[0].c[2] - parts[1].c[2]);
      if (globalThis.DEBUG_AFFINAGE) console.error('2 amas', parts.map((a) => a.c.map((v) => v.toFixed(0)).join('/') + '±' + a.s.toFixed(1)).join(' '), 'sep', sep.toFixed(1));
      if (sep > 2 * Math.max(parts[0].s, parts[1].s)) amas = parts;
    }
  }
  // écart robuste : une cheminée prise dans une petite face ne doit pas élargir la « couleur des tuiles »
  return { c, amas, s: Math.max(5, Math.min(d[Math.floor(d.length * 0.8)], 1.6 * d[d.length >> 1])), sab: Math.max(4, dab[Math.floor(dab.length * 0.8)]), chroma: Math.hypot(c[1], c[2]) };
}
// même tuile à l'ombre : la teinte reste, la luminosité baisse (seulement pour une tuile colorée, pas grise)
const memeTuileOmbre = (lab, i, st) => st.chroma > 12
  && Math.hypot(lab[i * 3 + 1] - st.c[1], lab[i * 3 + 2] - st.c[2]) < 1.2 * st.sab
  && lab[i * 3] > st.c[0] * 0.35 && lab[i * 3] < st.c[0] * 1.15;
const dist1 = (lab, i, c, s) => Math.hypot((lab[i * 3] - c[0]) * 0.7, lab[i * 3 + 1] - c[1], lab[i * 3 + 2] - c[2]) / s;
const distTuile = (lab, i, st) => (st.amas ? Math.min(dist1(lab, i, st.amas[0].c, st.amas[0].s), dist1(lab, i, st.amas[1].c, st.amas[1].s)) : dist1(lab, i, st.c, st.s));

// Zones connexes d'un masque binaire : [{ pixels, cx, cy }]
function zones(m, W, H, min) {
  const vu = new Uint8Array(W * H), pile = new Int32Array(W * H), out = [];
  for (let s0 = 0; s0 < W * H; s0++) {
    if (!m[s0] || vu[s0]) continue;
    let sp = 0; pile[sp++] = s0; vu[s0] = 1;
    const px = [];
    let sx = 0, sy = 0;
    while (sp) {
      const i = pile[--sp], x = i % W, y = (i / W) | 0;
      px.push(i); sx += x; sy += y;
      if (x > 0 && m[i - 1] && !vu[i - 1]) { vu[i - 1] = 1; pile[sp++] = i - 1; }
      if (x < W - 1 && m[i + 1] && !vu[i + 1]) { vu[i + 1] = 1; pile[sp++] = i + 1; }
      if (y > 0 && m[i - W] && !vu[i - W]) { vu[i - W] = 1; pile[sp++] = i - W; }
      if (y < H - 1 && m[i + W] && !vu[i + W]) { vu[i + W] = 1; pile[sp++] = i + W; }
    }
    if (px.length >= min) out.push({ pixels: px, cx: sx / px.length, cy: sy / px.length });
  }
  return out;
}

// Point bien à l'intérieur d'une zone (le pixel le plus loin du bord, à peu près)
function pointInterieur(z, W, H) {
  const dedans = new Set(z.pixels);
  let best = z.pixels[0], bd = -1;
  const pas = Math.max(1, Math.floor(z.pixels.length / 400));
  for (let k = 0; k < z.pixels.length; k += pas) {
    const i = z.pixels[k], x = i % W, y = (i / W) | 0;
    let r = 1;
    while (r < 60 && dedans.has(i - r) && dedans.has(i + r) && dedans.has(i - r * W) && dedans.has(i + r * W)) r++;
    if (r > bd) { bd = r; best = i; }
  }
  return [best % W, (best / W) | 0];
}

function dilater(m, W, H, r) {
  // carré de côté 2r+1 en deux passes
  const t = new Uint8Array(W * H), out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    let n = 0;
    for (let x = 0; x < Math.min(W, r); x++) n += m[y * W + x];
    for (let x = 0; x < W; x++) {
      if (x + r < W) n += m[y * W + x + r];
      if (x - r - 1 >= 0) n -= m[y * W + x - r - 1];
      t[y * W + x] = n > 0 ? 1 : 0;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    for (let y = 0; y < Math.min(H, r); y++) n += t[y * W + x];
    for (let y = 0; y < H; y++) {
      if (y + r < H) n += t[(y + r) * W + x];
      if (y - r - 1 >= 0) n -= t[(y - r - 1) * W + x];
      out[y * W + x] = n > 0 ? 1 : 0;
    }
  }
  return out;
}

// Rend les contours des faces retenues propres, en place :
// 1. fenêtres, lucarnes, Velux pris dans une face : retirés (contour de l'objet trouvé par le modèle) ;
// 2. bords : quelques pixels de tuiles semblables ajoutés (dernier rang au-dessus de la gouttière) ;
// 3. morceaux de toit oubliés (de l'autre côté d'une cheminée…) : ajoutés comme nouvelles faces.
async function affinerFaces(photo, faces, ev) {
  const W = photo.width, H = photo.height, N = W * H;
  const lab = labImage(ev.pix, N);
  const retenues = faces.filter((f) => f.proba >= 0.5);
  if (!retenues.length) return;
  // interdit : ciel et contours sûrement pas du toit (murs, arbres)
  const interdit = new Uint8Array(N);
  for (let i = 0; i < N; i++) interdit[i] = ev.ciel[i];
  const pris = new Uint8Array(N);
  for (const f of retenues) for (let i = 0; i < N; i++) if (f.masque[i]) pris[i] = 1;
  // sous la gouttière (une fois trouvée) : jamais du toit
  const sousEgout = (i) => !!(faces.egout && faces.egout.d && ((i / W) | 0) > faces.egout.a * (i % W) + faces.egout.b + 0.003 * H);
  // un contour rejeté (cheminée, mur) emporte parfois des tuiles avec lui (sous la cheminée) :
  // ses pixels de même couleur que les tuiles, collés à une face retenue, restent libres
  const stats0 = retenues.map((f) => statsTuiles(lab, f.masque)).filter(Boolean);
  const pres = dilater(pris, W, H, Math.max(3, Math.round(Math.max(W, H) * 0.01)));
  for (const f of faces) {
    if (f.proba >= 0.1) continue;
    const proche = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (f.masque[i] && stats0.some((st) => distTuile(lab, i, st) < 0.9)) proche[i] = 1;
    const garder = new Uint8Array(N);
    for (const z of zones(proche, W, H, N * 0.003)) if (z.pixels.some((i) => pres[i])) for (const i of z.pixels) garder[i] = 1;
    for (let i = 0; i < N; i++) if (f.masque[i] && !garder[i]) interdit[i] = 1;
  }

  // couleur de la façade juste sous l'égout : les joues et le devant des lucarnes, les souches de cheminée
  // enduites ont souvent cette couleur-là
  let facade = null;
  if (faces.egout) {
    const { a, b, x0, x1 } = faces.egout;
    const bande = new Uint8Array(N);
    for (let x = x0; x <= x1; x++) {
      const yb = a * x + b;
      for (let y = Math.round(yb + 0.02 * H); y < Math.min(H, yb + 0.1 * H); y++) {
        const i = y * W + x;
        if (!pris[i] && !ev.ciel[i]) bande[i] = 1;
      }
    }
    const sf = statsTuiles(lab, bande);
    const s0 = stats0[0] && retenues.reduce((p, f) => (f.aire * f.proba > p.aire * p.proba ? f : p));
    const st0 = s0 && statsTuiles(lab, s0.masque);
    if (sf && st0) {
      const ecart = Math.hypot((sf.c[0] - st0.c[0]) * 0.7, sf.c[1] - st0.c[1], sf.c[2] - st0.c[2]);
      if (ecart > 2 * Math.max(sf.s, 8)) facade = sf;
      if (globalThis.DEBUG_AFFINAGE) console.error('façade', sf.c.map((v) => v.toFixed(0)).join('/'), 's', sf.s.toFixed(1), 'écart', ecart.toFixed(1), facade ? 'gardée' : 'trop proche');
    }
  }

  for (const f of retenues) {
    const st = statsTuiles(lab, f.masque);
    if (!st) continue;
    f.tuiles = st;
    const m = f.masque, aireF = aire(m);
    // 1. objets qui ne ressemblent pas aux tuiles dans la face
    const loin = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (m[i] && distTuile(lab, i, st) > 1.9) loin[i] = 1;
    // une cheminée en briques donne des pixels « loin » éparpillés : on les relie (1 pixel) avant de compter
    const loinR = dilater(loin, W, H, 1);
    for (let i = 0; i < N; i++) loinR[i] = loinR[i] && m[i] ? 1 : 0;
    // d'abord les taches telles quelles (fenêtres, lucarnes), puis les taches reliées (cheminée en briques)
    const minObj = Math.max(30, aireF * 0.0015);
    const objets1 = zones(loin, W, H, minObj).sort((a, b) => b.pixels.length - a.pixels.length).slice(0, 14);
    const objets2 = zones(loinR, W, H, minObj).sort((a, b) => b.pixels.length - a.pixels.length).slice(0, 6);
    // taches couleur façade (devant de lucarne, souche enduite)
    let objets3 = [];
    if (facade) {
      const fac = new Uint8Array(N);
      for (let i = 0; i < N; i++) if (m[i] && distTuile(lab, i, facade) < 1.2) fac[i] = 1;
      objets3 = zones(dilater(fac, W, H, 1), W, H, minObj).sort((a, b) => b.pixels.length - a.pixels.length).slice(0, 6);
    }
    const objets = [...objets1, ...objets2, ...objets3];
    if (globalThis.DEBUG_AFFINAGE) console.error('face', aireF, 's', st.s.toFixed(1), 'amas', st.amas ? st.amas.map((a) => a.c.map((v) => v.toFixed(0)).join('/') + '±' + a.s.toFixed(1)).join(' ') : '-', 'loin', aire(loin), 'objets', objets.length);
    const retirer = new Uint8Array(N);
    for (const z of objets) {
      if (z.pixels.filter((i) => !retirer[i]).length < minObj) continue;
      const [x, y] = pointInterieur(z, W, H);
      let choix = null;
      try {
        for (const pr of await segmenter(photo, [[x, y, 1]])) {
          const o = nettoyer(pr.masque, W, H, x, y);
          if (!o) continue;
          const a = aire(o);
          // jusqu'à 30 % de la face (lucarne dans un petit pan) : la ressemblance aux tuiles protège le reste du toit
          if (a > aireF * 0.3 || a < z.pixels.length * 0.8) continue;
          let semblable = 0, n = 0, commeFacade = 0;
          for (let i = 0; i < N; i += 2) if (o[i]) { n++; if (distTuile(lab, i, st) < (st.amas ? 1.6 : 1.3)) semblable++; if (facade && distTuile(lab, i, facade) < 1.3) commeFacade++; }
          if (semblable / (n || 1) > 0.5 && commeFacade / (n || 1) < 0.5) continue;
          if (!choix || a > choix.a) choix = { o, a };
        }
      } catch (e) { /* détection indisponible : on retire seulement la tache */ }
      if (globalThis.DEBUG_AFFINAGE) console.error('objet', x, y, z.pixels.length, choix ? 'sam ' + choix.a : 'tache');
      // seulement si le modèle trouve un objet qui ne ressemble pas aux tuiles (pas une tache de mousse)
      // une fenêtre trouvée : est-ce le devant d'une lucarne ? On redemande au modèle avec des points tout autour
      // de la fenêtre ; s'il rend un objet plus grand qui ne ressemble toujours pas aux tuiles, on retire tout
      if (choix) {
        let bx0 = W, bx1 = 0, by0 = H, by1 = 0, cx = 0, cy = 0;
        for (let i = 0; i < N; i++) if (choix.o[i]) { const x = i % W, y = (i / W) | 0; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; cx += x; cy += y; }
        cx /= choix.a; cy /= choix.a;
        const dx = Math.max(4, (bx1 - bx0) * 0.18), dy = Math.max(4, (by1 - by0) * 0.18);
        const pts = [[cx, cy, 1], [bx0 - dx, cy, 1], [bx1 + dx, cy, 1], [cx, by0 - dy, 1]].filter(([x, y]) => x >= 0 && y >= 0 && x < W && y < H && m[Math.round(y) * W + Math.round(x)]);
        if (pts.length >= 3) {
          try {
            for (const pr of await segmenter(photo, pts)) {
              if (pr.score < 0.7) continue;
              const o = nettoyer(pr.masque, W, H, cx, cy);
              if (!o) continue;
              let a2 = 0, dedans = 0, semblable = 0, n = 0;
              for (let i = 0; i < N; i++) if (o[i]) { a2++; if (choix.o[i]) dedans++; if ((i & 1) === 0) { n++; if (distTuile(lab, i, st) < 1.3) semblable++; } }
              if (globalThis.DEBUG_AFFINAGE) console.error('  lucarne ?', a2, (dedans / choix.a).toFixed(2), (semblable / (n || 1)).toFixed(2));
              if (a2 > aireF * 0.4 || a2 < choix.a * 1.5 || dedans < choix.a * 0.8 || semblable / (n || 1) > 0.4) continue;
              if (a2 > choix.a) choix = { o, a: a2 };
            }
          } catch (e) { /* on garde la fenêtre seule */ }
        }
        for (let i = 0; i < N; i++) if (choix.o[i]) retirer[i] = 1;
      }
    }
    const retirerL = dilater(retirer, W, H, Math.max(1, Math.round(Math.max(W, H) / 500)));
    // un objet retiré (lucarne, fenêtre, cheminée) ne doit pas revenir par les étapes suivantes
    for (let i = 0; i < N; i++) if (retirerL[i]) interdit[i] = 1;
    // trous du contour (lucarnes, fenêtres que le modèle a déjà laissées de côté) : on n'y touche pas
    const vide = new Uint8Array(N);
    for (let i = 0; i < N; i++) vide[i] = m[i] ? 0 : 1;
    const trous = new Uint8Array(N);
    for (const z of zones(vide, W, H, 1)) {
      if (z.pixels.length > N * 0.3) continue;
      if (z.pixels.some((i) => { const x = i % W, y = (i / W) | 0; return x === 0 || y === 0 || x === W - 1 || y === H - 1; })) continue;
      for (const i of z.pixels) trous[i] = 1;
    }
    // 2. bords : tuiles semblables juste autour
    const autour = dilater(m, W, H, Math.max(2, Math.round(Math.max(W, H) * 0.008)));
    for (let i = 0; i < N; i++) {
      if (autour[i] && !m[i] && !trous[i] && !interdit[i] && !pris[i] && !sousEgout(i) && distTuile(lab, i, st) < 1.3) { m[i] = 1; pris[i] = 1; }
    }
    for (let i = 0; i < N; i++) if (retirerL[i]) m[i] = 0;
    f.aire = aire(m);
  }

  // 3. morceaux de toit oubliés : tuiles semblables à une face, ni prises ni interdites
  const stats = retenues.map((f) => f.tuiles).filter(Boolean);
  if (!stats.length) return;
  // bas de la face principale (la plus grande et la plus sûre)
  const principale = retenues.reduce((a, f) => (!a || f.aire * f.proba > a.aire * a.proba ? f : a), null);
  let basToit = 0;
  for (let i = N - 1; i >= 0; i--) if (principale.masque[i]) { basToit = (i / W) | 0; break; }
  // la ligne d'égout a été prise au bas de la face principale ; les derniers rangs au-dessus de la gouttière
  // manquent souvent au contour du modèle : on la descend tant que la bande ressemble encore aux tuiles
  if (faces.egout && !faces.egout.affine) {
    const e = faces.egout, stG = principale.tuiles || statsTuiles(lab, principale.masque);
    if (stG) {
      // une seule couleur de référence : celle des tuiles juste sous le bas du contour (rang d'égout)
      let ref = { c: stG.c, s: stG.s };
      if (stG.amas) {
        const hits = stG.amas.map((am) => {
          let t = 0;
          for (let k = 1; k <= 3; k++) for (let x = e.x0; x <= e.x1; x += 2) {
            const y = Math.round(e.a * x + e.b + k);
            if (y >= 0 && y < H && dist1(lab, y * W + x, am.c, am.s) < 1.3) t++;
          }
          return t;
        });
        ref = stG.amas[hits[0] >= hits[1] ? 0 : 1];
      }
      // la gouttière : par bandes de colonnes, la plus forte marche de luminosité sous les derniers rangs de tuiles ;
      // puis une droite passant par ces points (l'égout est souvent plus penché que le bas du contour)
      const px = ev.pix, lum = (i) => px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11;
      const kmax = Math.round(0.05 * H);
      let X0 = e.x0, X1 = e.x1;
      for (const f of retenues) {
        let fx0 = W, fx1 = 0;
        for (let i = 0; i < N; i += 3) if (f.masque[i]) { const x = i % W; if (x < fx0) fx0 = x; if (x > fx1) fx1 = x; }
        let dessus = 0;
        for (let x = fx0; x <= fx1; x += 4) for (let y = 0; y < H; y += 4) if (f.masque[y * W + x] && y <= e.a * x + e.b + 0.02 * H) dessus++;
        if (dessus > 20) { X0 = Math.min(X0, fx0); X1 = Math.max(X1, fx1); }
      }
      const pts = [], nb = 16, larg = (X1 - X0) / nb;
      for (let j = 0; j < nb; j++) {
        const xa = Math.round(X0 + j * larg), xb = Math.round(X0 + (j + 1) * larg);
        const score = [];
        for (let k = -Math.round(0.01 * H); k <= kmax; k++) {
          let n = 0, sc = 0, t = 0;
          for (let x = xa; x < xb; x += 2) {
            const y = Math.round(e.a * x + e.b + k);
            if (y < 2 || y >= H - 2) continue;
            n++; sc += lum((y + 2) * W + x) - lum((y - 2) * W + x);
            if (dist1(lab, y * W + x, ref.c, ref.s) < 1.3) t++;
          }
          score.push({ k, sc: n ? sc / n : 0, tuile: n ? t / n : 0 });
        }
        // marche vers le clair (gouttière, rive en zinc) ou vers le sombre (ombre sous la gouttière), la plus forte
        // tant qu'on est encore sur des tuiles juste au-dessus
        let best = null, fin = score.length;
        for (let q = 1; q < score.length; q++) {
          if (score[q - 1].tuile < 0.3 && score[q].k > 0) { fin = q; break; }
          const v = Math.abs(score[q].sc);
          if (!best || v > best.v) best = { v, k: score[q].k };
        }
        // la plus basse des fortes marches : la gouttière est sous le dernier rang
        if (best) for (let q = fin - 1; q >= 1; q--) if (Math.abs(score[q].sc) >= 0.6 * best.v) { best = { v: best.v, k: score[q].k }; break; }
        const med = score.map((o) => Math.abs(o.sc)).sort((p, q) => p - q)[score.length >> 1] || 1;
        if (best && best.v > 2 * med) pts.push([(xa + xb) / 2, e.a * (xa + xb) / 2 + e.b + best.k]);
      }
      let d = 0;
      if (pts.length >= 5) {
        // droite qui passe par le plus de points (une partie des bandes s'arrête sur un rang, pas sur la gouttière)
        const tol = Math.max(4, 0.005 * H);
        let meilleur = null;
        for (let p1 = 0; p1 < pts.length; p1++) for (let p2 = p1 + 1; p2 < pts.length; p2++) {
          const [xa, ya] = pts[p1], [xb, yb] = pts[p2];
          if (Math.abs(xb - xa) < larg * 2) continue;
          const aa = (yb - ya) / (xb - xa), bb = ya - aa * xa;
          if (Math.abs(aa - e.a) > 0.15) continue;
          let n = 0, bas = 0;
          for (const [x, y] of pts) if (Math.abs(y - (aa * x + bb)) < tol) { n++; bas += y; }
          // à égalité, la droite la plus basse (la gouttière est sous les rangs)
          if (!meilleur || n > meilleur.n || (n === meilleur.n && bas / n > meilleur.bas)) meilleur = { n, aa, bb, bas: bas / n };
        }
        let ga = e.a, gb = e.b;
        if (meilleur && meilleur.n >= 4) {
          let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
          for (const [x, y] of pts) if (Math.abs(y - (meilleur.aa * x + meilleur.bb)) < tol) { n++; sx += x; sy += y; sxx += x * x; sxy += x * y; }
          ga = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1); gb = (sy - ga * sx) / n;
        }
        // la gouttière ne remonte pas au-dessus du bas du contour
        const xm = (X0 + X1) / 2;
        if (Math.abs(ga - e.a) < 0.15 && ga * xm + gb >= e.a * xm + e.b - 0.01 * H) {
          d = Math.round(ga * xm + gb - (e.a * xm + e.b));
          e.a = ga; e.b = gb - d; e.x0 = Math.min(e.x0, X0); e.x1 = Math.max(e.x1, X1);
        }
      }
      if (globalThis.DEBUG_AFFINAGE) console.error('gouttière', pts.length, 'points', pts.map(([x, y]) => Math.round(x) + ',' + Math.round(y)).join(' '), 'droite', e.a.toFixed(3), e.b.toFixed(0));
      e.b += d; e.d = d || 1; e.affine = true;
      if (globalThis.DEBUG_AFFINAGE) console.error('égout descendu de', d, 'px');
    }
  }
  const libre = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (pris[i] || interdit[i]) continue;
    // sous la gouttière (ligne d'égout prolongée), ce n'est plus du toit
    if (faces.egout && ((i / W) | 0) > faces.egout.a * (i % W) + faces.egout.b + (faces.egout.d ? 0.003 : 0.012) * H) continue;
    for (const st of stats) if (distTuile(lab, i, st) < 1.1 || memeTuileOmbre(lab, i, st)) { libre[i] = 1; break; }
  }
  // deux tours : un morceau de l'autre côté d'une cheminée ne touche une face qu'après l'ajout du morceau d'en dessous
  for (let tour = 0; tour < 2; tour++) {
    // seulement à côté d'une face déjà trouvée (pas la route ni une voiture au loin)
    const voisin = dilater(pris, W, H, Math.max(3, Math.round(Math.max(W, H) * 0.02)));
    const avant = faces.length;
    const libreT = new Uint8Array(N);
    for (let i = 0; i < N; i++) libreT[i] = libre[i] && !pris[i] ? 1 : 0;
    const restes = zones(libreT, W, H, N * 0.006).filter((z) => z.pixels.some((i) => voisin[i])).sort((a, b) => b.pixels.length - a.pixels.length).slice(0, tour ? 2 : 4);
    if (globalThis.DEBUG_AFFINAGE) console.error('restes', tour, zones(libreT, W, H, N * 0.006).map((z) => [Math.round(z.cx), Math.round(z.cy), z.pixels.length, z.pixels.some((i) => voisin[i])].join(':')).join(' '));
    for (const z of restes) {
      const [x, y] = pointInterieur(z, W, H);
      let choix = null;
      // le point dans le morceau, et « pas ici » au milieu des faces voisines déjà trouvées
      const pts = [[x, y, 1]];
      for (const f of retenues) if (f.point) pts.push([f.point[0], f.point[1], 0]);
      try {
        for (const pr of await segmenter(photo, pts)) {
          if (pr.score < 0.6) continue;
          const o = nettoyer(pr.masque, W, H, x, y);
          if (!o) continue;
          let a = 0, semblable = 0, conflit = 0;
          for (let i = 0; i < N; i++) {
            if (!o[i]) continue;
            a++;
            if (pris[i] || interdit[i]) conflit++;
            else if (libre[i]) semblable++;
          }
          if (globalThis.DEBUG_AFFINAGE) console.error('reste', x, y, 'score', pr.score.toFixed(2), 'aire', (a / N).toFixed(3), 'conflit', (conflit / a).toFixed(2), 'semblable', (semblable / a).toFixed(2));
          if (a < N * 0.006 || a > N * 0.3 || conflit > a * 0.2 || semblable < a * 0.6) continue;
          if (!choix || a > choix.a) choix = { o, a, semblable: semblable / a };
        }
      } catch (e) { /* on garde le morceau tel quel */ }
      let o;
      if (choix) o = choix.o;
      else {
        // le modèle ne sépare pas ce morceau : on prend la zone de tuiles semblables elle-même, lissée
        if (z.pixels.length > N * 0.08) continue;
        o = new Uint8Array(N);
        for (const i of z.pixels) o[i] = 1;
        const r = Math.max(2, Math.round(Math.max(W, H) / 250));
        const plein = dilater(o, W, H, r);
        const inv = new Uint8Array(N);
        for (let i = 0; i < N; i++) inv[i] = plein[i] ? 0 : 1;
        const ferme = dilater(inv, W, H, r);
        for (let i = 0; i < N; i++) o[i] = !ferme[i] && !interdit[i] ? 1 : 0;
      }
      for (let i = 0; i < N; i++) if (o[i] && (pris[i] || interdit[i])) o[i] = 0;
      const mes = mesuresContour(photo, o, ev);
      if (globalThis.DEBUG_AFFINAGE) console.error('ajout proba', mes.proba.toFixed(2));
      // plus bas que le bas du toit : route, voiture, terrasse
      let basO = 0;
      for (let i = N - 1; i >= 0; i--) if (o[i]) { basO = (i / W) | 0; break; }
      if (basO > basToit + 0.08 * H) continue;
      // un morceau coupé (sous une cheminée, entre deux faces) a une forme bizarre pour le tri toit / pas toit :
      // s'il a la couleur des tuiles voisines et reste dans la hauteur du toit, on le garde
      if (choix && mes.proba < 0.4 && choix.semblable < 0.75) continue;
      const nf = { masque: o, aire: aire(o), point: [x, y], proba: Math.max(mes.proba, 0.5), mesures: mes, ajoute: true };
      for (let i = 0; i < N; i++) if (o[i]) pris[i] = 1;
      faces.push(nf);
    }
    if (faces.length === avant) break;
  }

  // 4. petits trous entre deux faces (sous une cheminée, au bord d'un morceau ajouté) :
  // tuiles semblables restées libres, rattachées à la face qu'elles touchent le plus
  const gardees = faces.filter((f) => f.proba >= 0.5);
  const idx = new Int16Array(N).fill(-1);
  gardees.forEach((f, k) => { for (let i = 0; i < N; i++) if (f.masque[i]) idx[i] = k; });
  // les trous d'une face (lucarnes, fenêtres de toit retirées) restent des trous
  const protege = new Uint8Array(N);
  for (const f of gardees) {
    const vide = new Uint8Array(N);
    for (let i = 0; i < N; i++) vide[i] = f.masque[i] ? 0 : 1;
    for (const z of zones(vide, W, H, 1)) {
      if (z.pixels.length > N * 0.3) continue;
      if (z.pixels.some((i) => { const x = i % W, y = (i / W) | 0; return x === 0 || y === 0 || x === W - 1 || y === H - 1; })) continue;
      for (const i of z.pixels) protege[i] = 1;
    }
  }
  const reste = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (libre[i] && idx[i] < 0 && !protege[i]) reste[i] = 1;
  const r = Math.max(2, Math.round(Math.max(W, H) / 300));
  for (const z of zones(reste, W, H, N * 0.0008)) {
    if (z.pixels.length > N * 0.03) continue;
    const touche = new Map();
    let bas = 0;
    for (const i of z.pixels) {
      const x = i % W, y = (i / W) | 0;
      if (y > bas) bas = y;
      for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const k = idx[yy * W + xx];
        if (k >= 0) touche.set(k, (touche.get(k) || 0) + 1);
      }
    }
    if (globalThis.DEBUG_AFFINAGE && z.pixels.length > N * 0.002) console.error('trou ?', Math.round(z.cx), Math.round(z.cy), z.pixels.length, [...touche.entries()].join(' '));
    if (!touche.size || bas > basToit + 0.08 * H) continue;
    // assez de bord commun : pas une bande de mur qui frôle le toit
    const tri = [...touche.entries()].sort((a, b) => b[1] - a[1]);
    const [k, n] = tri[0];
    if (n < Math.sqrt(z.pixels.length) * 0.5) continue;
    // un morceau qui ne touche qu'une face et qui n'est pas minuscule : souvent le toit du voisin
    const entre2 = tri.length > 1 && tri[1][1] >= Math.sqrt(z.pixels.length) * 0.2;
    if (!entre2 && z.pixels.length > N * 0.002) continue;
    const f = gardees[k];
    for (const i of z.pixels) f.masque[i] = 1;
    f.bouche = true;
    if (globalThis.DEBUG_AFFINAGE) console.error('trou bouché', Math.round(z.cx), Math.round(z.cy), z.pixels.length, n);
  }
  // fentes entre deux faces et liseré au bord (rang d'égout, joint entre deux morceaux) : fermeture de l'ensemble
  // du toit, puis 1 pixel de plus vers l'extérieur ; chaque pixel ajouté va à la face la plus proche
  {
    const r = Math.max(2, Math.round(Math.max(W, H) / 250));
    const union = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (idx[i] >= 0 || gardees.some((f) => f.masque[i])) union[i] = 1;
    const plein = dilater(union, W, H, r);
    const inv = new Uint8Array(N);
    for (let i = 0; i < N; i++) inv[i] = plein[i] ? 0 : 1;
    const ferme = dilater(inv, W, H, r);
    const bord = dilater(union, W, H, 1);
    const cible = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (!union[i] && !ev.ciel[i] && !interdit[i] && !protege[i] && !sousEgout(i) && (!ferme[i] || bord[i])) cible[i] = 1;
    // propagation depuis les faces (au plus r pas)
    const lab2 = new Int16Array(N).fill(-1);
    gardees.forEach((f, k) => { for (let i = 0; i < N; i++) if (f.masque[i]) lab2[i] = k; });
    let front = [];
    for (let i = 0; i < N; i++) if (lab2[i] >= 0) { const x = i % W; if ((x > 0 && cible[i - 1]) || (x < W - 1 && cible[i + 1]) || (i >= W && cible[i - W]) || (i < N - W && cible[i + W])) front.push(i); }
    for (let pas = 0; pas < r + 1 && front.length; pas++) {
      const suiv = [];
      for (const i of front) {
        const x = i % W;
        for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
          if (j < 0 || j >= N || !cible[j] || lab2[j] >= 0) continue;
          lab2[j] = lab2[i]; gardees[lab2[i]].masque[j] = 1; gardees[lab2[i]].bouche = true; suiv.push(j);
        }
      }
      front = suiv;
    }
  }
  // poussière de pixels oubliés (ombre entre deux tuiles) dans une face complétée
  for (const f of gardees) {
    if (!f.bouche) continue;
    delete f.bouche;
    const vide = new Uint8Array(N);
    for (let i = 0; i < N; i++) vide[i] = f.masque[i] ? 0 : 1;
    for (const z of zones(vide, W, H, 1)) if (z.pixels.length < N * 0.0002) for (const i of z.pixels) f.masque[i] = 1;
    f.aire = aire(f.masque);
  }
  regrouperChantier(faces, gardees, lab, W, H, ev, basToit);
}

// 5. Toit en chantier (liteaux neufs visibles, tuiles empilées, échelle) : le relief de la photo serait celui
// des liteaux, pas d'un toit. Ces faces seront rendues avec la nouvelle tuile dessinée rang par rang, et les
// morceaux d'un même versant coupés par une lucarne ou une échelle sont regroupés pour que les rangs se suivent.
// La pile de tuiles et l'échelle posées sur le toit sont recouvertes (elles ne seront plus là une fois le toit fait).
function regrouperChantier(faces, gardees, lab, W, H, ev, basToit) {
  const N = W * H;
  const stats = gardees.map((f) => statsTuiles(lab, f.masque));
  // liteaux neufs : un des deux amas de couleur de la face est jaune clair (bois frais), pas une brique orangée
  const jaune = (st) => !!(st && st.amas && st.amas.some((a) => a.c[0] > 50 && a.c[2] > 33 && a.c[2] > 1.8 * Math.abs(a.c[1])));
  gardees.forEach((f, k) => {
    f.chantier = jaune(stats[k]);
    if (globalThis.DEBUG_AFFINAGE) console.error('chantier ?', k, stats[k]?.amas ? stats[k].amas.map((a) => a.c.map((v) => v.toFixed(0)).join('/')).join(' ') : '-', f.chantier);
  });
  if (!gardees.some((f) => f.chantier)) return;
  const e = faces.egout;
  // bas d'une face posé sur l'égout : écart médian de son bord bas à la ligne d'égout
  const surEgout = (f) => {
    if (!e) return false;
    const ecarts = [];
    for (let x = 0; x < W; x += 4) {
      let yb = -1;
      for (let y = H - 1; y >= 0; y--) if (f.masque[y * W + x]) { yb = y; break; }
      if (yb >= 0) ecarts.push(Math.abs(yb - (e.a * x + e.b)));
    }
    if (ecarts.length < 5) return false;
    ecarts.sort((a, b) => a - b);
    return ecarts[Math.floor(ecarts.length * 0.3)] < 0.03 * H;
  };
  const r = Math.max(3, Math.round(Math.max(W, H) * 0.01));
  const groupes = [];
  const pris = new Int16Array(gardees.length).fill(-1);
  gardees.forEach((f0, k0) => {
    if (!f0.chantier || pris[k0] >= 0) return;
    const membres = [k0];
    pris[k0] = groupes.length;
    const union = Uint8Array.from(f0.masque);
    let ajout = true;
    while (ajout) {
      ajout = false;
      const pres = dilater(union, W, H, r);
      gardees.forEach((f, k) => {
        if (pris[k] >= 0) return;
        const geo = coinsDepuisMasque(f.masque, W, H);
        if (!geo || geo.forme === 'triangle') return;
        let contact = 0;
        for (let i = 0; i < N; i++) if (f.masque[i] && pres[i]) contact++;
        if (contact < Math.sqrt(f.aire) * 0.5) return;
        if (!f.chantier && !surEgout(f)) return;
        if (!surEgout(f0) && !f.chantier) return;
        membres.push(k); pris[k] = groupes.length; ajout = true;
        for (let i = 0; i < N; i++) if (f.masque[i]) union[i] = 1;
      });
    }
    groupes.push({ membres, union });
  });
  for (const [g, gr] of groupes.entries()) {
    const { membres, union } = gr;
    const principale = membres.reduce((p, k) => (gardees[k].aire > gardees[p].aire ? k : p), membres[0]);
    const st = stats[principale];
    // trous à recouvrir : entre deux morceaux (échelle) ou enfermés dans le versant (pile de tuiles),
    // s'ils ressemblent aux tuiles ou aux liteaux ; une lucarne (enduit, vitre) reste un trou
    const rf = Math.max(3, Math.round(Math.max(W, H) / 80));
    const plein = dilater(union, W, H, rf);
    const inv = new Uint8Array(N);
    for (let i = 0; i < N; i++) inv[i] = plein[i] ? 0 : 1;
    const ferme = dilater(inv, W, H, rf);
    const dehors = new Uint8Array(N);
    for (let i = 0; i < N; i++) dehors[i] = ferme[i] ? 1 : 0;
    // enfermé : partie de « dehors » qui ne touche pas le bord de l'image
    for (const z of zones(dehors, W, H, 1)) {
      if (z.pixels.some((i) => { const x = i % W, y = (i / W) | 0; return x === 0 || y === 0 || x === W - 1 || y === H - 1; })) continue;
      for (const i of z.pixels) dehors[i] = 0;
    }
    const cand = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (!union[i] && !dehors[i] && !ev.ciel[i]) {
      if (e && ((i / W) | 0) > e.a * (i % W) + e.b + 0.003 * H) continue;
      cand[i] = 1;
    }
    const cible = gardees[principale];
    const garde = new Uint8Array(N); // lucarnes : restent des trous
    for (const z of zones(cand, W, H, 1)) {
      if (z.pixels.length > N * 0.04) continue;
      let sembl = 0, bas = 0;
      for (const i of z.pixels) {
        if (distTuile(lab, i, st) < 1.6) sembl++;
        bas = Math.max(bas, (i / W) | 0);
      }
      const ok = z.pixels.length < N * 0.0003 || (sembl > z.pixels.length * 0.45 && bas < basToit + 0.03 * H);
      if (globalThis.DEBUG_AFFINAGE && z.pixels.length > N * 0.001) console.error('chantier trou', Math.round(z.cx), Math.round(z.cy), z.pixels.length, (sembl / z.pixels.length).toFixed(2), ok ? 'recouvert' : 'gardé');
      if (!ok) { for (const i of z.pixels) garde[i] = 1; continue; }
      for (const i of z.pixels) { cible.masque[i] = 1; union[i] = 1; }
    }
    // tour d'une lucarne (corniche, appui enduits) pris dans la face : rendu à la lucarne, sinon la nouvelle
    // tuile passerait par-dessus et la lucarne perdrait sa forme
    {
      const pres = dilater(garde, W, H, Math.max(3, Math.round(Math.max(W, H) * 0.02)));
      const autre = new Uint8Array(N);
      for (let i = 0; i < N; i++) if (pres[i] && union[i] && distTuile(lab, i, st) > 2) autre[i] = 1;
      const contact = dilater(garde, W, H, 1);
      let n = 0;
      for (const z of zones(autre, W, H, 1)) {
        if (!z.pixels.some((i) => contact[i])) continue;
        for (const i of z.pixels) { union[i] = 0; garde[i] = 1; for (const k of membres) gardees[k].masque[i] = 0; }
        n += z.pixels.length;
      }
      if (globalThis.DEBUG_AFFINAGE) console.error('chantier tour de lucarne rendu', n);
    }
    // liteaux restés à nu le long d'une lucarne (entre la joue et le toit) : recouverts aussi
    const liteau = st && st.amas ? st.amas.reduce((p, a) => (a.c[2] > p.c[2] ? a : p)) : null;
    if (liteau) {
      const anneau = dilater(union, W, H, Math.max(2, Math.round(Math.max(W, H) * 0.012)));
      const jaunes = new Uint8Array(N);
      for (let i = 0; i < N; i++) if (anneau[i] && !union[i] && !ev.ciel[i] && dist1(lab, i, liteau.c, liteau.s) < 1.3
        && !(e && ((i / W) | 0) > e.a * (i % W) + e.b + 0.003 * H)) jaunes[i] = 1;
      const contact = dilater(union, W, H, 1);
      let n = 0;
      for (const z of zones(jaunes, W, H, 1)) {
        if (!z.pixels.some((i) => contact[i])) continue;
        for (const i of z.pixels) { cible.masque[i] = 1; union[i] = 1; }
        n += z.pixels.length;
      }
      // petits trous laissés entre les liteaux ajoutés
      const vide = new Uint8Array(N);
      for (let i = 0; i < N; i++) vide[i] = union[i] ? 0 : 1;
      for (const z of zones(vide, W, H, 1)) if (z.pixels.length < N * 0.0003) for (const i of z.pixels) { cible.masque[i] = 1; union[i] = 1; }
      if (globalThis.DEBUG_AFFINAGE) console.error('chantier liteaux ajoutés', n);
    }
    // petits toits des lucarnes
    gr.lucarnes = lucarnesDuVersant({ garde, union, cible, membres: membres.map((k) => gardees[k]), lab, st, W, H, ev });
    // bout des liteaux en escalier le long d'un arêtier ou d'une rive : une fois couvert, le bord est droit.
    // Fermeture par un disque : les encoches (ciel, arbre derrière, bout de liteau) sont comblées ; une lucarne reste.
    {
      const R = Math.max(3, Math.round(Math.max(W, H) / 70));
      const dil = distanceChamfer(union, W, H);
      const hors = new Uint8Array(N);
      for (let i = 0; i < N; i++) hors[i] = dil[i] > R ? 1 : 0;
      const dh = distanceChamfer(hors, W, H);
      const enc = new Uint8Array(N);
      for (let i = 0; i < N; i++) {
        if (union[i] || dh[i] <= R) continue;
        if (e && ((i / W) | 0) > e.a * (i % W) + e.b + 0.003 * H) continue;
        if (!garde[i]) enc[i] = 1;
      }
      let n = 0;
      for (const z of zones(enc, W, H, 1)) {
        if (z.pixels.length > N * 0.003) continue;
        for (const i of z.pixels) { cible.masque[i] = 1; union[i] = 1; }
        n += z.pixels.length;
      }
      if (globalThis.DEBUG_AFFINAGE) console.error('chantier encoches comblées', n);
    }
    rognerDebord({ garde, union, membres: membres.map((k) => gardees[k]), lucarnes: gr.lucarnes, lab, st, W, H });
    // derniers bouts de liteaux d'un ou deux pixels au bord (le long d'une lucarne, d'un arêtier)
    for (let t = 0; t < 2; t++) {
      const bord = [];
      for (let i = W; i < N - W; i++) if (!union[i] && estLiteau(lab, i) && lab[i * 3 + 2] > 26 && (union[i - 1] || union[i + 1] || union[i - W] || union[i + W])) bord.push(i);
      for (const i of bord) { union[i] = 1; garde[i] = 0; cible.masque[i] = 1; }
    }
    for (const k of membres) gardees[k].aire = aire(gardees[k].masque);
    gr.coins = coinsVersant(union, W, H);
    for (const k of membres) { gardees[k].chantier = true; gardees[k].plan = g; }
    if (globalThis.DEBUG_AFFINAGE) console.error('versant en chantier', g, 'faces', membres.join(','));
  }
  faces.plans = groupes.map((g) => ({ masque: g.union, coins: g.coins, lucarnes: g.lucarnes, membres: g.membres.map((k) => gardees[k]) }));
}

// Bois frais, au soleil ou à l'ombre : bien plus jaune que l'enduit à luminosité égale
const estLiteau = (lab, i) => lab[i * 3 + 2] > 14 && lab[i * 3 + 2] > 0.45 * lab[i * 3];
// Tuile en place ou liteau (y compris liteau à l'ombre), par opposition à l'enduit, au zinc et aux arbres
const boisOuTuile = (lab, i, st) => (lab[i * 3 + 1] > 6 && distTuile(lab, i, st) < 1.6)
  || estLiteau(lab, i);

// Enveloppe convexe de points [x, y], dans le sens horaire à l'écran
function enveloppe(pts) {
  const t = [...pts].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const croix = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const demi = (l) => { const h = []; for (const p of l) { while (h.length >= 2 && croix(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  return demi(t).concat(demi(t.reverse()));
}
// Pixels dont le centre est dans un polygone
function remplirPolygone(poly, W, H, f) {
  const y0 = Math.max(0, Math.floor(Math.min(...poly.map((p) => p[1])))), y1 = Math.min(H - 1, Math.ceil(Math.max(...poly.map((p) => p[1]))));
  for (let y = y0; y <= y1; y++) {
    const xs = [];
    for (let k = 0; k < poly.length; k++) {
      const [ax, ay] = poly[k], [bx, by] = poly[(k + 1) % poly.length];
      if ((ay <= y) !== (by <= y)) xs.push(ax + (y - ay) * (bx - ax) / (by - ay));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.ceil(xs[k])); x <= Math.min(W - 1, xs[k + 1]); x++) f(y * W + x);
  }
}

// Lucarnes à petit toit en croupe, sur un versant en chantier. La corniche (bande sombre au-dessus de l'enduit) donne
// l'égout du petit toit ; son sommet est là où deux arêtes claires (bois d'arêtier) partent vers les bouts de la
// corniche. Rend [{ faces: [{ coins: [sommet, bas droit, bas gauche], cote }], aretes: [[p, q]] }] ; le contour de la
// lucarne est aussi remis au propre (corniche et appui compris). Sans corniche ni arêtes nettes, rien ne change.
function lucarnesDuVersant({ garde, union, cible, membres, lab, st, W, H, ev }) {
  const N = W * H, T = Math.max(W, H), res = [];
  const Lf = new Float32Array(N), Af = new Float32Array(N); // lissés 3 × 3 : luminosité ; clarté + jaune (arêtier en bois)
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    let v = 0;
    let j = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const o = ((y + b) * W + x + a) * 3; v += lab[o]; j += lab[o + 2]; }
    Lf[y * W + x] = v / 9; Af[y * W + x] = (v + j) / 9;
  }
  for (const z of zones(garde, W, H, N * 0.002)) {
    let x0 = W, x1 = 0, y0 = H, y1 = 0;
    const trou = new Uint8Array(N);
    for (const i of z.pixels) { trou[i] = 1; const x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const large = x1 - x0;
    if (large < W * 0.04 || y1 - y0 > 3 * large) continue;
    // 1. corniche : bande très sombre qui touche le haut du trou et court sur presque toute sa largeur
    const pres = dilater(trou, W, H, Math.max(4, Math.round(T * 0.01)));
    const sombre = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (pres[i] && Lf[i] < 24) sombre[i] = 1;
    let corniche = null;
    for (const c of zones(sombre, W, H, 30)) {
      let a = W, b = 0, bas = 0, haut = H;
      for (const i of c.pixels) { const x = i % W, y = (i / W) | 0; a = Math.min(a, x); b = Math.max(b, x); haut = Math.min(haut, y); bas = Math.max(bas, y); }
      if (b - a < large * 0.7 || haut > y0 + 0.2 * (y1 - y0) || c.pixels.length > 0.25 * (b - a) * (bas - haut + 1) + 0.12 * large * large) continue;
      if (!corniche || c.pixels.length > corniche.pixels.length) corniche = { ...c, a, b };
    }
    if (!corniche) continue;
    const dessus = enveloppe(corniche.pixels.map((i) => [i % W, (i / W) | 0]));
    const G = dessus.reduce((p, q) => (q[0] < p[0] ? q : p)), D = dessus.reduce((p, q) => (q[0] > p[0] || (q[0] === p[0] && q[1] < p[1]) ? q : p));
    // coin de la corniche (avant / joue) : point le plus au-dessus de la corde
    const ecart = (p) => ((G[1] + (D[1] - G[1]) * (p[0] - G[0]) / (D[0] - G[0])) - p[1]);
    const C = dessus.reduce((p, q) => (ecart(q) > ecart(p) ? q : p));
    let B1 = G, B2 = D, L = null, R = null;
    if (ecart(C) > 0.05 * (D[0] - G[0])) {
      if (C[0] - G[0] < D[0] - C[0]) { B1 = C; L = G; } else { B2 = C; R = D; }
    }
    // la corniche peut retourner vers le bas à l'autre bout : le vrai bout est le plus haut près de l'extrémité
    if (!R) B2 = dessus.filter((p) => p[0] > D[0] - 0.05 * large).reduce((p, q) => (q[1] < p[1] ? q : p));
    if (!L) B1 = dessus.filter((p) => p[0] < G[0] + 0.05 * large).reduce((p, q) => (q[1] < p[1] ? q : p));

    // 2. sommet du petit toit : deux arêtes plus claires que leurs côtés
    const av = Math.hypot(B2[0] - B1[0], B2[1] - B1[1]);
    const lire = (x, y) => { const i = Math.round(y) * W + Math.round(x); return i >= 0 && i < N ? Af[i] : 0; };
    const arete = (A, B) => {
      const n = Math.hypot(B[0] - A[0], B[1] - A[1]), dx = (B[0] - A[0]) / n, dy = (B[1] - A[1]) / n, e = Math.max(2.5, T * 0.0031);
      let s = 0, k = 0;
      for (let t = 3; t < n - 3; t++, k++) {
        const x = A[0] + dx * t, y = A[1] + dy * t;
        s += lire(x, y) - 0.5 * (lire(x - dy * e, y + dx * e) + lire(x + dy * e, y - dx * e));
      }
      return k ? s / k : 0;
    };
    const pas = Math.max(1, T / 1100), corde = (x) => B1[1] + (B2[1] - B1[1]) * (x - B1[0]) / (B2[0] - B1[0]);
    // hauteur d'un point au-dessus de la droite PQ, en part de la longueur PQ (négative : pan caché derrière la façade)
    const auDessus = ([P, Q], x, y) => ((Q[0] - P[0]) * (P[1] - y) - (P[0] - x) * (Q[1] - P[1])) / ((Q[0] - P[0]) ** 2 + (Q[1] - P[1]) ** 2);
    const bout = L ? [L, B1] : R ? [B2, R] : null;
    const joueVue = bout && Math.abs(bout[1][0] - bout[0][0]) > 0.25 * av; // joue bien visible : son petit pan l'est aussi
    let sommet = null;
    // l'arêtier s'arrête un peu au-dessus de la corniche (gouttière) : quelques hauteurs d'arrivée essayées.
    // Un sommet trop bas donnerait des lignes parallèles aux liteaux, claires elles aussi.
    for (let x = B1[0] + 0.05 * av; x <= B2[0] - 0.05 * av; x += pas) for (let y = corde(x) - 0.6 * av; y <= corde(x) - 0.17 * av; y += pas) {
      const i = Math.round(y) * W + Math.round(x);
      if (i < 0 || !union[i]) continue;
      // la joue vue de côté a elle aussi un petit pan : le sommet n'est pas dans le prolongement de sa corniche
      if (bout) {
        const h = auDessus(bout, x, y);
        if (Math.abs(h) < 0.15 || (joueVue && h < 0)) continue;
      }
      let g = -1e9, d = -1e9;
      for (const h of [0, 0.03 * av, 0.06 * av, 0.09 * av]) { g = Math.max(g, arete([x, y], [B1[0], B1[1] - h])); d = Math.max(d, arete([x, y], [B2[0], B2[1] - h])); }
      const v = g + d + 2 * Math.min(g, d);
      if (!sommet || v > sommet.v) sommet = { v, g, d, p: [x, y] };
    }
    if (globalThis.DEBUG_AFFINAGE) console.error('lucarne', 'joue', L || R, 'corniche', B1, B2, 'sommet', sommet && sommet.p.map(Math.round), sommet && [sommet.g, sommet.d].map((v) => v.toFixed(1)));
    if (!sommet || Math.min(sommet.g, sommet.d) < 5) continue;
    const A = sommet.p;

    // 3. contour de la lucarne au propre : enduit, vitrage, corniche, appui ; sans les liteaux du tour
    const corps = new Uint8Array(N), autour = dilater(trou, W, H, Math.max(3, Math.round(T * 0.02)));
    for (let i = 0; i < N; i++) {
      if (!autour[i] || ev.ciel[i]) continue;
      if (trou[i]) corps[i] = 1;
      else if (union[i] && ((i / W) | 0) > y0 + 0.6 * (y1 - y0) && lab[i * 3] > 30 && Math.hypot(lab[i * 3 + 1], lab[i * 3 + 2]) < 12) corps[i] = 1;
    }
    // liteaux et tuiles au bord du trou : ce n'est pas la lucarne
    const r = Math.max(2, Math.round(T * 0.004));
    const dedans = distanceChamfer(corps.map((v) => (v ? 0 : 1)), W, H);
    for (let i = 0; i < N; i++) if (corps[i] && dedans[i] < 4 * r && boisOuTuile(lab, i, st)) corps[i] = 0;
    for (const i of corniche.pixels) corps[i] = 1;
    // ouverture : les filaments (joints d'ombre entre deux rangs) tombent
    const erode = distanceChamfer(corps.map((v) => (v ? 0 : 1)), W, H);
    const noyau = new Uint8Array(N);
    for (let i = 0; i < N; i++) noyau[i] = erode[i] > r ? 1 : 0;
    const gros = zones(noyau, W, H, 1).sort((a, b) => b.pixels.length - a.pixels.length)[0];
    if (!gros) continue;
    const coeur = new Uint8Array(N);
    for (const i of gros.pixels) coeur[i] = 1;
    const large2 = distanceChamfer(coeur, W, H);
    const pts = corniche.pixels.map((i) => [i % W, (i / W) | 0]);
    for (let i = 0; i < N; i++) if (corps[i] && large2[i] <= (((i / W) | 0) > y0 + 0.7 * (y1 - y0) ? T * 0.014 : r)) pts.push([i % W, (i / W) | 0]);
    const contour = enveloppe(pts);
    for (const i of z.pixels) garde[i] = 0;
    // ce que l'ancien trou prenait en trop sur les liteaux est recouvert
    for (const i of z.pixels) if (boisOuTuile(lab, i, st)) { union[i] = 1; cible.masque[i] = 1; }
    // creux du contour (sous le retour de la corniche) : les liteaux qu'on y voit sont du toit
    const plein = new Uint8Array(N), bois = new Uint8Array(N);
    remplirPolygone(contour, W, H, (i) => { plein[i] = 1; });
    const m = Math.max(2, Math.round(T * 0.002));
    for (let i = 0; i < N; i++) if (plein[i] && ev.ciel[i] === 0) {
      const x = i % W, y = (i / W) | 0;
      let k = 0, n = 0;
      for (let b = -m; b <= m; b++) for (let a = -m; a <= m; a++) if (x + a >= 0 && x + a < W && y + b >= 0 && y + b < H) { n++; k += estLiteau(lab, i + a + b * W) ? 1 : 0; }
      if (k > 0.45 * n) bois[i] = 1;
    }
    for (const c of zones(bois, W, H, 12)) if (c.pixels.some((i) => !plein[i - 1] || !plein[i + 1])) for (const i of c.pixels) { plein[i] = 0; union[i] = 1; cible.masque[i] = 1; }
    // liseré de liteaux d'un ou deux pixels au bord de la lucarne
    for (let t = 0; t < 2; t++) {
      const bord = [];
      for (let i = W; i < N - W; i++) if (plein[i] && estLiteau(lab, i) && (!plein[i - 1] || !plein[i + 1] || !plein[i - W] || !plein[i + W])) bord.push(i);
      for (const i of bord) { plein[i] = 0; union[i] = 1; cible.masque[i] = 1; }
    }
    for (let i = 0; i < N; i++) if (plein[i]) { garde[i] = 1; union[i] = 0; for (const f of membres) f.masque[i] = 0; }

    // 4. pans du petit toit
    const faces = [{ coins: [A, B2, B1], cote: 'avant' }], aretes = [[A, B1], [A, B2]];
    if (bout && auDessus(bout, A[0], A[1]) > 0) faces.push({ coins: [A, bout[1], bout[0]], cote: 'joue' });
    // éclairage de chaque petit pan : ses liteaux comparés à ceux du grand versant autour
    const clarte = (test) => { const v = []; for (let y = Math.max(0, y0 - large); y < y1; y++) for (let x = Math.max(0, x0 - large); x < Math.min(W, x1 + large); x++) { const i = y * W + x; if (union[i] && estLiteau(lab, i) && lab[i * 3] > 45 && test(i)) v.push(lab[i * 3]); } v.sort((a, b) => a - b); return v.length > 40 ? v[v.length >> 1] : null; };
    const petit = new Uint8Array(N);
    faces.forEach((f, k) => remplirPolygone(f.coins, W, H, (i) => { petit[i] = k + 1; }));
    const ref = clarte((i) => !petit[i]);
    faces.forEach((f, k) => { const c = ref && clarte((i) => petit[i] === k + 1); f.lumiere = c ? Math.min(1.12, Math.max(0.85, c / ref)) : 1; });
    for (const f of faces) remplirPolygone(f.coins, W, H, (i) => { if (!garde[i]) { union[i] = 1; cible.masque[i] = 1; } });
    res.push({ faces, aretes, contour });
  }
  return res;
}

// Le contour du versant déborde parfois sur l'arbre ou le ciel derrière : on retire, depuis le bord, les zones où il
// n'y a presque ni tuile ni liteau. L'intérieur (échelle, piles, ombres) n'est pas touché.
function rognerDebord({ garde, union, membres, lucarnes, lab, st, W, H }) {
  const N = W * H, r = Math.max(2, Math.round(Math.max(W, H) * 0.003));
  const toit = new Uint8Array(N);
  for (let i = 0; i < N; i++) toit[i] = boisOuTuile(lab, i, st) ? 1 : 0;
  for (const l of lucarnes) for (const f of l.faces) remplirPolygone(f.coins, W, H, (i) => { toit[i] = 2; });
  // part de toit autour de chaque pixel (image intégrale)
  const S = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) { let l = 0; for (let x = 0; x < W; x++) { l += toit[y * W + x] ? 1 : 0; S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + l; } }
  const part = (x, y) => {
    const a = Math.max(0, x - r), b = Math.min(W, x + r + 1), c = Math.max(0, y - r), d = Math.min(H, y + r + 1);
    return (S[d * (W + 1) + b] - S[c * (W + 1) + b] - S[d * (W + 1) + a] + S[c * (W + 1) + a]) / ((b - a) * (d - c));
  };
  const pile = [], ote = new Uint8Array(N);
  const essai = (i) => { if (union[i] && toit[i] !== 2 && part(i % W, (i / W) | 0) < 0.45) { union[i] = 0; pile.push(i); } };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (union[i] && ((x > 0 && !union[i - 1] && !garde[i - 1]) || (x < W - 1 && !union[i + 1] && !garde[i + 1]) || (y > 0 && !union[i - W] && !garde[i - W]))) essai(i);
  }
  let n = 0;
  while (pile.length) {
    const i = pile.pop(), x = i % W;
    n++;
    ote[i] = 1;
    for (const f of membres) f.masque[i] = 0;
    if (x > 0) essai(i - 1); if (x < W - 1) essai(i + 1); if (i >= W) essai(i - W); if (i < N - W) essai(i + W);
  }
  // échelle posée sur le toit : elle touche le bas du versant, mais il y a du toit des deux côtés
  const portee = Math.round(W * 0.05);
  for (let y = 0; y < H; y++) {
    let dernier = -1e9;
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!union[i] && !garde[i]) continue;
      if (x - dernier > 1 && x - dernier <= portee) for (let j = i - (x - dernier) + 1; j < i; j++) if (ote[j]) { union[j] = 1; membres[0].masque[j] = 1; n--; }
      dernier = x;
    }
  }
  if (globalThis.DEBUG_AFFINAGE) console.error('chantier débord retiré', n);
}

// Distance (en pixels, approchée 3-4) au pixel le plus proche du masque
function distanceChamfer(m, W, H) {
  const N = W * H, d = new Float32Array(N);
  for (let i = 0; i < N; i++) d[i] = m[i] ? 0 : 1e9;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + 1);
    if (y > 0) {
      v = Math.min(v, d[i - W] + 1);
      if (x > 0) v = Math.min(v, d[i - W - 1] + 1.4142);
      if (x < W - 1) v = Math.min(v, d[i - W + 1] + 1.4142);
    }
    d[i] = v;
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x;
    let v = d[i];
    if (x < W - 1) v = Math.min(v, d[i + 1] + 1);
    if (y < H - 1) {
      v = Math.min(v, d[i + W] + 1);
      if (x < W - 1) v = Math.min(v, d[i + W + 1] + 1.4142);
      if (x > 0) v = Math.min(v, d[i + W - 1] + 1.4142);
    }
    d[i] = v;
  }
  return d;
}

// Repère d'un versant entier : faîtage et égout (droites ajustées sur le haut et le bas du contour, sans
// les arêtiers ni les bouts cachés), côtés verticaux. Les colonnes de tuiles d'un versant vu de face sont
// à peu près verticales sur la photo ; un côté en biais (arêtier, arbre) pencherait toutes les tuiles.
function coinsVersant(m, W, H) {
  const hauts = [], bass = [];
  let xa = W, xb = -1;
  for (let x = 0; x < W; x += 2) {
    let y0 = -1, y1 = -1;
    for (let y = 0; y < H; y++) if (m[y * W + x]) { if (y0 < 0) y0 = y; y1 = y; }
    if (y0 < 0) continue;
    hauts.push([x, y0]); bass.push([x, y1]);
    xa = Math.min(xa, x); xb = Math.max(xb, x);
  }
  if (hauts.length < 20) return null;
  const tol = Math.max(3, 0.006 * H);
  // droite qui passe par le plus de points ; à égalité, la plus haute (faîtage) ou la plus basse (égout)
  const ajuster = (pts, haut) => {
    let best = null;
    const n = pts.length;
    for (let t = 0; t < 400; t++) {
      const p = pts[(t * 7919) % n], q = pts[(t * 104729 + 13) % n];
      if (Math.abs(q[0] - p[0]) < W * 0.1) continue;
      const a = (q[1] - p[1]) / (q[0] - p[0]), b = p[1] - a * p[0];
      if (Math.abs(a) > 0.4) continue;
      let k = 0, sy = 0;
      for (const [x, y] of pts) if (Math.abs(y - (a * x + b)) < tol) { k++; sy += y; }
      const score = k - (haut ? 1 : -1) * sy / (k || 1) * 1e-6;
      if (!best || score > best.score) best = { a, b, score };
    }
    if (!best) return null;
    // moindres carrés sur les points retenus
    let n2 = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const [x, y] of pts) if (Math.abs(y - (best.a * x + best.b)) < tol) { n2++; sx += x; sy += y; sxx += x * x; sxy += x * y; }
    const a = (n2 * sxy - sx * sy) / (n2 * sxx - sx * sx || 1);
    return { a, b: (sy - a * sx) / n2 };
  };
  const h = ajuster(hauts, true), b = ajuster(bass, false);
  if (!h || !b) return null;
  const y = (l, x) => l.a * x + l.b;
  if (y(b, xa) - y(h, xa) < H * 0.05 || y(b, xb) - y(h, xb) < H * 0.05) return null;
  return [[xa, y(h, xa)], [xb, y(h, xb)], [xb, y(b, xb)], [xa, y(b, xa)]];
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

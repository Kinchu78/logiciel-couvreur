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

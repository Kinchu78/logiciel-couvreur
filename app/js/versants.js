// Versants du toit : à partir de la profondeur estimée sur la photo (une valeur par point, plus grande = plus
// près), on retrouve les plans du toit. Sur un plan, cette valeur est une fonction affine a·x + b·y + c :
// chaque versant est donc un morceau où elle est affine, et l'arête entre deux versants (arêtier, noue,
// faîtage) est la droite où les deux plans se rejoignent.

const med = (t) => { if (!t.length) return 0; const s = Float32Array.from(t).sort(); return s[s.length >> 1]; };

// Ajuste a·x + b·y + c (moindres carrés pondérés par « garde ») ; idx : liste de points
export function ajuster(D, w, idx, plan = null, tau = 0) {
  let n = 0, sx = 0, sy = 0, sd = 0, sxx = 0, sxy = 0, syy = 0, sxd = 0, syd = 0;
  for (const i of idx) {
    const x = i % w, y = (i / w) | 0, d = D[i];
    let p = 1;
    if (plan) { const r = Math.abs(d - plan[0] * x - plan[1] * y - plan[2]) / tau; if (r >= 1.5) continue; p = (1 - (r / 1.5) ** 2) ** 2; }
    n += p; sx += p * x; sy += p * y; sd += p * d; sxx += p * x * x; sxy += p * x * y; syy += p * y * y; sxd += p * x * d; syd += p * y * d;
  }
  if (n < 6) return null;
  const mx = sx / n, my = sy / n, md = sd / n;
  const xx = sxx / n - mx * mx, xy = sxy / n - mx * my, yy = syy / n - my * my, xd = sxd / n - mx * md, yd = syd / n - my * md;
  const det = xx * yy - xy * xy;
  if (Math.abs(det) < 1e-9) return null;
  const a = (xd * yy - yd * xy) / det, b = (yd * xx - xd * xy) / det;
  return [a, b, md - a * mx - b * my];
}

// Plans locaux sur une fenêtre (2r+1)² : a, b, valeur au centre, écart type du reste
function plansLocaux(D, w, h, r) {
  const n = w * h, A = new Float32Array(n), B = new Float32Array(n), C = new Float32Array(n), R = new Float32Array(n).fill(1e9);
  let s2 = 0; for (let k = -r; k <= r; k++) s2 += k * k;
  const c = 2 * r + 1, N = c * c, S = s2 * c;
  for (let y = r; y < h - r; y++) for (let x = r; x < w - r; x++) {
    let sd = 0, sx = 0, sy = 0, sq = 0;
    for (let v = -r; v <= r; v++) { const o = (y + v) * w + x; let l = 0; for (let u = -r; u <= r; u++) { const d = D[o + u]; l += d; sx += u * d; sq += d * d; } sd += l; sy += v * l; }
    const i = y * w + x, a = sx / S, b = sy / S, m = sd / N;
    A[i] = a; B[i] = b; C[i] = m; R[i] = Math.sqrt(Math.max(0, sq / N - m * m - (a * a + b * b) * S / N));
  }
  return { A, B, C, R };
}

function composante(m, w, h, dep, marque, num) {
  const pile = [dep], out = []; marque[dep] = num;
  while (pile.length) {
    const i = pile.pop(), x = i % w; out.push(i);
    if (x > 0 && m[i - 1] && marque[i - 1] !== num) { marque[i - 1] = num; pile.push(i - 1); }
    if (x < w - 1 && m[i + 1] && marque[i + 1] !== num) { marque[i + 1] = num; pile.push(i + 1); }
    if (i >= w && m[i - w] && marque[i - w] !== num) { marque[i - w] = num; pile.push(i - w); }
    if (i < m.length - w && m[i + w] && marque[i + w] !== num) { marque[i + w] = num; pile.push(i + w); }
  }
  return out;
}

// Normale (dans le repère de l'appareil photo) du plan a·x + b·y + c : la profondeur estimée est l'inverse de
// la distance, donc le plan a pour normale (f·a, f·b, valeur au centre de la photo).
export const normale = ([a, b, c], cam) => {
  const v = [cam.f * a, cam.f * b, a * cam.cx + b * cam.cy + c], l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const angle = (u, v) => Math.acos(Math.min(1, Math.max(-1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]))) * 180 / Math.PI;

const V4 = (w) => [-1, 1, -w, w];

// D : profondeur (w × h), T : part de toit (0 à 1) au même format ; cam : { f, cx, cy } en pixels de D
// → { plans: [{ p, n, taille }], lab } ; lab : numéro du plan de chaque point (-1 : pas du toit)
export function trouverVersants(D, w, h, T, cam, opt = {}) {
  const n = w * h, r = opt.r || 3;
  const L = plansLocaux(D, w, h, r);
  const coeur = []; for (let i = 0; i < n; i++) if (T[i] > 0.6 && L.R[i] < 1e8) coeur.push(i);
  if (coeur.length < 60) return { plans: [], lab: new Int8Array(n).fill(-1) };
  const sigma = med(coeur.map((i) => L.R[i]));
  const val = Float32Array.from(coeur, (i) => D[i]).sort();
  const etendue = val[(val.length * 0.95) | 0] - val[(val.length * 0.05) | 0];
  const tau = Math.max(2.2 * sigma, etendue * 0.02);
  const libre = new Uint8Array(n); let toit = 0;
  for (let i = 0; i < n; i++) if (T[i] > 0.45) { libre[i] = 1; toit++; }
  // 1. morceaux plans, du plus grand au plus petit
  let plans = [];
  const dedans = new Uint8Array(n), marque = new Int32Array(n), lab = new Int8Array(n).fill(-1);
  let num = 0;
  for (let tour = 0; tour < 14; tour++) {
    const germes = coeur.filter((i) => libre[i] && L.R[i] < 1.6 * sigma);
    if (germes.length < 8) break;
    let best = null;
    const pas = Math.max(1, (germes.length / 40) | 0);
    for (let g = (pas / 2) | 0; g < germes.length; g += pas) {
      const i0 = germes[g], x0 = i0 % w, y0 = (i0 / w) | 0;
      let p = [L.A[i0], L.B[i0], L.C[i0] - L.A[i0] * x0 - L.B[i0] * y0], z = null;
      for (let it = 0; it < 4; it++) {
        const t = tau * (it < 2 ? 1.3 : 1);
        for (let i = 0; i < n; i++) dedans[i] = libre[i] && Math.abs(D[i] - p[0] * (i % w) - p[1] * ((i / w) | 0) - p[2]) < t ? 1 : 0;
        if (!dedans[i0]) { z = null; break; }
        z = composante(dedans, w, h, i0, marque, ++num);
        const q = ajuster(D, w, z, p, t);
        if (!q) { z = null; break; }
        p = q;
      }
      if (z && (!best || z.length > best.z.length)) best = { p, z };
    }
    if (!best || best.z.length < Math.max(12, toit * 0.006)) break;
    for (const i of best.z) { libre[i] = 0; lab[i] = plans.length; }
    plans.push({ p: best.p, z: best.z, n: normale(best.p, cam) });
  }
  // 2. deux morceaux voisins de même pente et de même orientation, sans marche entre eux : un seul versant
  // (la profondeur estimée est un peu bombée, et un toit ancien aussi)
  const vu = lab.slice(); // étend les morceaux dans les trous pour connaître les voisins
  for (let it = 0; it < 12; it++) {
    const av = vu.slice(); let k = 0;
    for (let i = w; i < n - w; i++) if (av[i] < 0 && T[i] > 0.45) for (const o of V4(w)) if (av[i + o] >= 0) { vu[i] = av[i + o]; k++; break; }
    if (!k) break;
  }
  const front = new Map();
  for (let i = 0; i < n - w; i++) for (const o of [1, w]) {
    const a = vu[i], b = vu[i + o];
    if (a >= 0 && b >= 0 && a !== b) { const c = a < b ? a * 64 + b : b * 64 + a; (front.get(c) || front.set(c, []).get(c)).push(i); }
  }
  const vers = plans.map((_, k) => k);
  const val2 = (p, i) => p[0] * (i % w) + p[1] * ((i / w) | 0) + p[2];
  // écart d'un groupe de points à son plan, en part de la distance (médiane)
  const bombe = (z, p) => med(Array.from({ length: Math.min(400, z.length) }, (_, k) => { const i = z[(k * z.length / Math.min(400, z.length)) | 0]; return Math.abs(val2(p, i) - D[i]) / D[i]; }));
  const refus = new Set();
  const tour = plans.map(() => 0); // longueur de contact de chaque morceau avec les autres
  for (const [c, pts] of front) { tour[c >> 6] += pts.length; tour[c & 63] += pts.length; }
  for (;;) {
    let best = null;
    for (const [c, pts] of front) {
      const a = vers[c >> 6], b = vers[c & 63];
      if (a === b || pts.length < 3 || refus.has(`${Math.min(a, b)},${Math.max(a, b)},${plans[a].z.length + plans[b].z.length}`)) continue;
      const g = angle(plans[a].n, plans[b].n);
      const petit = Math.min(plans[a].z.length, plans[b].z.length) < toit * 0.04;
      if (g > (petit ? 20 : 17)) continue;
      const saut = med(pts.map((i) => Math.abs(val2(plans[a].p, i) - val2(plans[b].p, i)) / D[i]));
      const note = g + saut * 200;
      if (!best || note < best.note) best = { a, b, note, g, saut, pts: pts.length };
    }
    if (!best) break;
    let { a, b } = best;
    if (plans[b].z.length > plans[a].z.length) [a, b] = [b, a];
    const z = plans[a].z.concat(plans[b].z), p = ajuster(D, w, z) || plans[a].p;
    // une vraie marche (deux toits l'un derrière l'autre) laisse un écart au plan commun ; un simple bombé, non
    const contact = best.pts / Math.max(1, Math.min(tour[a], tour[b]));
    if (best.saut > 0.035 && bombe(z, p) > (contact > 0.6 ? 0.045 : 0.022)) { refus.add(`${Math.min(a, b)},${Math.max(a, b)},${z.length}`); continue; }
    plans[a] = { p, z, n: normale(p, cam) }; tour[a] += tour[b];
    for (let k = 0; k < vers.length; k++) if (vers[k] === b) vers[k] = a;
  }
  // un morceau presque parallèle et entouré par un plus grand lui appartient (toit un peu bombé)
  for (let encore = true; encore;) {
    encore = false;
    const ks = [...new Set(vers)];
    const c2 = new Map(), tot = new Map();
    for (const [c, pts] of front) { const a = vers[c >> 6], b = vers[c & 63]; if (a === b) continue; for (const [p, q] of [[a, b], [b, a]]) { c2.set(p * 64 + q, (c2.get(p * 64 + q) || 0) + pts.length); tot.set(p, (tot.get(p) || 0) + pts.length); } }
    for (const a of ks) for (const b of ks) {
      if (encore || a === b || plans[b].z.length > plans[a].z.length) continue;
      const part = (c2.get(b * 64 + a) || 0) / (tot.get(b) || 1), perim = (c2.get(b * 64 + a) || 0) / Math.sqrt(plans[b].z.length);
      if (part < 0.6 || perim < 1.2 || angle(plans[a].n, plans[b].n) > 15) continue;
      const z = plans[a].z.concat(plans[b].z), p = ajuster(D, w, z) || plans[a].p;
      if (bombe(z, p) > 0.04) continue;
      plans[a] = { p, z, n: normale(p, cam) };
      for (let k = 0; k < vers.length; k++) if (vers[k] === b) vers[k] = a;
      encore = true;
    }
  }
  // 3. on ne garde que ce qui peut être un versant : ni façade, ni dessous de toit
  const gardes = [...new Set(vers)].map((k) => plans[k]).filter((p) => p.n[1] > (p.z.length > toit * 0.15 ? 0.3 : 0.42) && p.z.length > Math.max(20, toit * 0.012)).sort((p, q) => q.z.length - p.z.length);
  const autres = [...new Set(vers)].map((k) => plans[k]).filter((p) => !gardes.includes(p) && p.n[1] < 0.5 && p.z.length > toit * 0.008);
  return { plans: gardes, autres, tau, sigma, local: L, toit };
}

// Partage du toit entre les versants : écart au plan et accord de la pente locale, puis lissage par voisinage
export function partager(D, w, h, T, res, cam, seuil = 0.4) {
  const n = w * h, { local } = res, plans = [...res.plans, ...res.autres], K = plans.length;
  const cout = plans.map(({ p, n: N }) => {
    const c = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const d = Math.abs(D[i] - p[0] * (i % w) - p[1] * ((i / w) | 0) - p[2]) / (0.03 * Math.max(D[i], 0.2));
      let g = 1;
      if (local.R[i] < 1e8) { const x = i % w, y = (i / w) | 0; g = angle(normale([local.A[i], local.B[i], local.C[i] - local.A[i] * x - local.B[i] * y], cam), N) / 20; }
      c[i] = Math.min(d, 3) + 0.7 * Math.min(g, 2);
    }
    return c;
  });
  const lab = new Int8Array(n).fill(-1), S = cout.map((c) => c.slice());
  const x8 = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1];
  for (let it = 0; it < 10; it++) {
    for (let i = 0; i < n; i++) {
      if (T[i] <= seuil) { lab[i] = -1; continue; }
      let b = -1, v = 1e9;
      for (let k = 0; k < K; k++) if (S[k][i] < v) { v = S[k][i]; b = k; }
      lab[i] = b;
    }
    for (let i = w; i < n - w; i++) {
      const x = i % w; if (x < 1 || x > w - 2) continue;
      for (let k = 0; k < K; k++) { let v = 0; for (const o of x8) { const l = lab[i + o]; if (l >= 0 && l !== k) v++; } S[k][i] = cout[k][i] + 0.4 * v; }
    }
  }
  // cases où la carte « toit » hésite, mais exactement dans le plan d'un versant voisin
  const doute = new Uint8Array(n);
  const but = new Int8Array(n).fill(-1);
  for (let i = 0; i < n; i++) if (lab[i] < 0) { let b = -1, v = T[i] > 0.08 ? 0.75 : 0.5; for (let k = 0; k < res.plans.length; k++) if (cout[k][i] < v) { v = cout[k][i]; b = k; } but[i] = b; doute[i] = b >= 0 ? 1 : 0; }
  for (let it = 0, ch = true; ch && it < 60; it++) {
    ch = false;
    for (let i = w; i < n - w; i++) if (doute[i] && lab[i] < 0) { const x = i % w; if (x < 1 || x > w - 2) continue; for (const o of V4(w)) if (lab[i + o] === but[i]) { lab[i] = but[i]; ch = true; break; } }
  }
  return lab;
}

// ---------- contours en pleine résolution ----------

// Zones connexes : liste de tableaux de pixels
function zonesDe(m, W, H, min) {
  const vu = new Uint8Array(W * H), pile = new Int32Array(W * H), out = [];
  for (let s = 0; s < W * H; s++) {
    if (!m[s] || vu[s]) continue;
    let sp = 0; pile[sp++] = s; vu[s] = 1; const px = [];
    while (sp) {
      const i = pile[--sp], x = i % W; px.push(i);
      if (x > 0 && m[i - 1] && !vu[i - 1]) { vu[i - 1] = 1; pile[sp++] = i - 1; }
      if (x < W - 1 && m[i + 1] && !vu[i + 1]) { vu[i + 1] = 1; pile[sp++] = i + 1; }
      if (i >= W && m[i - W] && !vu[i - W]) { vu[i - W] = 1; pile[sp++] = i - W; }
      if (i < W * H - W && m[i + W] && !vu[i + W]) { vu[i + W] = 1; pile[sp++] = i + W; }
    }
    if (px.length >= min) out.push(px);
  }
  return out;
}

function dilate(m, W, H, r) {
  const t = new Uint8Array(W * H), out = new Uint8Array(W * H);
  if (r < 1) { out.set(m); return out; }
  for (let y = 0; y < H; y++) { let n = 0; const o = y * W; for (let x = 0; x < Math.min(W, r); x++) n += m[o + x]; for (let x = 0; x < W; x++) { if (x + r < W) n += m[o + x + r]; if (x - r - 1 >= 0) n -= m[o + x - r - 1]; t[o + x] = n > 0 ? 1 : 0; } }
  for (let x = 0; x < W; x++) { let n = 0; for (let y = 0; y < Math.min(H, r); y++) n += t[y * W + x]; for (let y = 0; y < H; y++) { if (y + r < H) n += t[(y + r) * W + x]; if (y - r - 1 >= 0) n -= t[(y - r - 1) * W + x]; out[y * W + x] = n > 0 ? 1 : 0; } }
  return out;
}
const inverse01 = (m) => { const o = new Uint8Array(m.length); for (let i = 0; i < m.length; i++) o[i] = m[i] ? 0 : 1; return o; };
const erode = (m, W, H, r) => inverse01(dilate(inverse01(m), W, H, r));
export { erode as eroder, dilate as dilater };

// Plan de la grille de profondeur ramené aux pixels de la photo
const planPhoto = ([a, b, c], g) => [a / g.e, b / g.e, c - a * (g.x0 / g.e + 0.5) - b * (g.y0 / g.e + 0.5)];
const en = (p, x, y) => p[0] * x + p[1] * y + p[2];

// Versant de chaque pixel. Entre deux versants qui se touchent (arêtier, noue), la limite est une droite : celle
// qui passe par le plus de points de la limite de la grille.
function versantParPixel(V, W, H) {
  const { lab, w, h, g, plans } = V, K = plans.length, regle = new Map(), bords = new Map();
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const a = lab[y * w + x]; if (a < 0 || a >= K) continue;
    for (const [dx, dy] of [[1, 0], [0, 1]]) { const b = lab[(y + dy) * w + x + dx]; if (b < 0 || b >= K || b === a) continue; const c = Math.min(a, b) * 64 + Math.max(a, b); (bords.get(c) || bords.set(c, []).get(c)).push([x + dx / 2, y + dy / 2, a < b ? dx : -dx, a < b ? dy : -dy]); }
  }
  for (const [c, q] of bords) {
    if (q.length < 8) continue;
    let best = null; const pas = Math.max(1, (q.length / 26) | 0);
    for (let i = 0; i < q.length; i += pas) for (let j = i + pas; j < q.length; j += pas) {
      const ux = q[j][0] - q[i][0], uy = q[j][1] - q[i][1], L = Math.hypot(ux, uy); if (L < 6) continue;
      let n = 0; for (const [x, y] of q) if (Math.abs((x - q[i][0]) * uy - (y - q[i][1]) * ux) / L < 1.6) n++;
      if (!best || n > best.n) best = { n, i, j };
    }
    if (!best || best.n < Math.max(7, q.length * 0.35)) continue;
    const o = q[best.i], ux0 = q[best.j][0] - o[0], uy0 = q[best.j][1] - o[1], L0 = Math.hypot(ux0, uy0);
    const s = q.filter(([x, y]) => Math.abs((x - o[0]) * uy0 - (y - o[1]) * ux0) / L0 < 1.8);
    let mx = 0, my = 0, xx = 0, xy = 0, yy = 0; for (const [x, y] of s) { mx += x; my += y; } mx /= s.length; my /= s.length;
    for (const [x, y] of s) { xx += (x - mx) ** 2; xy += (x - mx) * (y - my); yy += (y - my) ** 2; }
    const t = 0.5 * Math.atan2(2 * xy, xx - yy), ux = Math.cos(t), uy = Math.sin(t);
    let nx = -uy, ny = ux, v = 0; for (const [, , a, b] of s) v += a * nx + b * ny; // (nx, ny) : du premier vers le second
    if (v < 0) { nx = -nx; ny = -ny; }
    let t0 = 1e9, t1 = -1e9; for (const [x, y] of s) { const k = (x - mx) * ux + (y - my) * uy; t0 = Math.min(t0, k); t1 = Math.max(t1, k); }
    regle.set(c, { x: g.x0 + (mx + 0.5) * g.e, y: g.y0 + (my + 0.5) * g.e, ux, uy, nx, ny, t0: (t0 - 2.5) * g.e, t1: (t1 + 2.5) * g.e });
  }
  const A = new Int8Array(W * H).fill(-1), vus = new Uint8Array(64);
  for (let y = 0; y < H; y++) {
    const v = Math.floor((y - g.y0) / g.e);
    if (v < 0 || v >= h) continue;
    for (let x = 0; x < W; x++) {
      const u = Math.floor((x - g.x0) / g.e);
      if (u < 0 || u >= w) continue;
      let l = lab[v * w + u];
      if (l < 0 || l >= K) { A[y * W + x] = l; continue; }
      const c = [];
      for (let dv = -2; dv <= 2; dv++) for (let du = -2; du <= 2; du++) { const U = u + du, Y = v + dv; if (U < 0 || Y < 0 || U >= w || Y >= h) continue; const q = lab[Y * w + U]; if (q >= 0 && q < K && q !== l && !vus[q]) { vus[q] = 1; c.push(q); } }
      for (const q of c) {
        vus[q] = 0;
        const a0 = Math.min(l, q), b0 = Math.max(l, q), r = regle.get(a0 * 64 + b0);
        if (!r) continue;
        const X = x - r.x, Y = y - r.y, t = X * r.ux + Y * r.uy;
        if (t < r.t0 || t > r.t1) continue;
        l = X * r.nx + Y * r.ny > 0 ? b0 : a0;
      }
      A[y * W + x] = l;
    }
  }
  return { A, regle };
}

// Contour extérieur d'une zone (suivi de bord), points dans l'ordre
function contour(m, W, H) {
  let s = -1; for (let i = 0; i < W * H; i++) if (m[i]) { s = i; break; }
  if (s < 0) return [];
  const D = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const pts = []; let x = s % W, y = (s / W) | 0, d = 6; const x0 = x, y0 = y;
  for (let k = 0; k < 8 * (W + H); k++) {
    pts.push([x, y]);
    let t = -1;
    for (let q = 0; q < 8; q++) { const dd = (d + 6 + q) % 8, X = x + D[dd][0], Y = y + D[dd][1]; if (X >= 0 && Y >= 0 && X < W && Y < H && m[Y * W + X]) { t = dd; break; } }
    if (t < 0) break;
    x += D[t][0]; y += D[t][1]; d = t;
    if (x === x0 && y === y0 && pts.length > 2) break;
  }
  return pts;
}

// Polygone simplifié (Douglas-Peucker) d'un contour fermé : indices gardés
function simplifier(pts, tol) {
  const n = pts.length;
  if (n < 8) return [0, n - 1];
  let a = 0, b = 0, m = -1;
  for (let i = 0; i < n; i++) { const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2; if (d > m) { m = d; b = i; } }
  const garde = new Set([a, b]);
  const pile = [[a, b], [b, n]];
  while (pile.length) {
    const [i, j] = pile.pop();
    const [x1, y1] = pts[i], [x2, y2] = pts[j % n], L = Math.hypot(x2 - x1, y2 - y1) || 1;
    let q = -1, dm = tol;
    for (let k = i + 1; k < j; k++) { const d = Math.abs((pts[k][0] - x1) * (y2 - y1) - (pts[k][1] - y1) * (x2 - x1)) / L; if (d > dm) { dm = d; q = k; } }
    if (q >= 0) { garde.add(q); pile.push([i, q], [q, j]); }
  }
  return [...garde].sort((p, q) => p - q);
}

// Droite d'un bord calée sur la photo : on cherche la position (et une petite inclinaison) qui sépare le mieux
// la couleur des tuiles, d'un côté, de ce qu'il y a de l'autre ; à défaut, le plus fort contraste.
// Bi, Bo : recherche vers l'intérieur et vers l'extérieur, en pixels
function calerDroite(q0, q1, nx, ny, lab, W, H, Bi, Bo, exclu, milieu) {
  const L = Math.hypot(q1[0] - q0[0], q1[1] - q0[1]), n = Math.max(12, Math.min(260, Math.round(L / 2))), F = Math.max(10, Math.round((Bi + Bo) * 0.6));
  const lire = (x, y) => { x = Math.round(x); y = Math.round(y); return x < 1 || y < 1 || x >= W - 1 || y >= H - 1 ? -1 : y * W + x; };
  const ref = [[], []], col = [];
  for (let j = 0; j < n; j++) {
    const t = (j + 0.5) / n, x = q0[0] + (q1[0] - q0[0]) * t, y = q0[1] + (q1[1] - q0[1]) * t, c = [];
    for (let k = -Bi - F; k <= Bo + F; k++) {
      const i = lire(x + nx * k, y + ny * k);
      c.push(i);
      if (i >= 0 && (k < -Bi - 1 || k > Bo + 1) && !(k < 0 && exclu && exclu[i])) ref[k > 0 ? 1 : 0].push(i);
    }
    col.push(c);
  }
  if (ref[0].length < 40 || ref[1].length < 40) return null;
  const st = ref.map((l) => { const m = [0, 0, 0], v = [0, 0, 0]; for (const i of l) for (let c = 0; c < 3; c++) m[c] += lab[i * 3 + c]; for (let c = 0; c < 3; c++) m[c] /= l.length; for (const i of l) for (let c = 0; c < 3; c++) v[c] += (lab[i * 3 + c] - m[c]) ** 2; return { m, v: v.map((q) => q / l.length + 9) }; });
  let sep = 0; for (let c = 0; c < 3; c++) sep += (st[0].m[c] - st[1].m[c]) ** 2 / ((st[0].v[c] + st[1].v[c]) / 2);
  sep = Math.sqrt(sep);
  const T = Bi + Bo + 1, couleur = sep > 1.3;
  const S = col.map((c) => {
    const s = new Float32Array(T + 1);
    if (couleur) {
      const w = new Float32Array(T); let tot = 0;
      for (let k = 0; k < T; k++) {
        const i = c[k + F]; if (i < 0) continue;
        let l = 0; for (let q = 0; q < 3; q++) { const v = lab[i * 3 + q]; l += (v - st[1].m[q]) ** 2 / st[1].v[q] - (v - st[0].m[q]) ** 2 / st[0].v[q] + Math.log(st[1].v[q] / st[0].v[q]); }
        w[k] = Math.max(-2, Math.min(2, l / 2)); tot += w[k];
      }
      s[0] = -tot; for (let k = 0; k < T; k++) s[k + 1] = s[k] + 2 * w[k];
    }
    // contraste de part et d'autre de la position
    for (let k = 0; k <= T; k++) { const i = c[k + F - 2], j = c[k + F + 1]; if (i >= 0 && j >= 0) s[k] += Math.min(30, Math.hypot(lab[i * 3] - lab[j * 3], lab[i * 3 + 1] - lab[j * 3 + 1], lab[i * 3 + 2] - lab[j * 3 + 2])) * (couleur ? 0.08 : 0.3); }
    return s;
  });
  let best = null, moy = 0, nb = 0;
  const dm = Math.max(3, Math.round(L * 0.05)), m0 = Bi + (milieu || 0);
  for (let a = 0; a <= T; a++) for (let b = Math.max(0, a - dm); b <= Math.min(T, a + dm); b++) {
    let v = 0; for (let j = 0; j < n; j++) v += S[j][Math.round(a + (b - a) * (j + 0.5) / n)];
    if (a === b) { moy += v; nb++; }
    v -= n * 0.05 * (Math.abs(a - m0) + Math.abs(b - m0)) / 2;
    if (!best || v > best.v) best = { v, a, b };
  }
  const sur = couleur || best.v - moy / nb > n * 1.2;
  return sur ? { sep, d0: best.a - Bi - 0.5, d1: best.b - Bi - 0.5, sur } : { sep, d0: milieu || 0, d1: milieu || 0, sur };
}

// Redresse les longs bords d'une zone : bord droit, calé sur la photo. Modifie R ; « autre » : pixels d'un autre
// versant (la limite avec lui est déjà une droite), « exclu » : objets à ne jamais recouvrir
function redresser(M, R, W, H, lab, autre, exclu, lignes, flou, e, fixe = null) {
  const G = Math.max(W, H), B = Math.max(5, Math.round(G * 0.0085));
  const pts = contour(M, W, H);
  if (pts.length < 40) return;
  const ks = simplifier(pts, Math.max(3, G * 0.0055)), N = pts.length;
  for (let s = 0; s < ks.length; s++) {
    const i0 = ks[s], i1 = s + 1 < ks.length ? ks[s + 1] : ks[0] + N, nb = i1 - i0;
    const P0 = pts[i0], P1 = pts[i1 % N], L = Math.hypot(P1[0] - P0[0], P1[1] - P0[1]);
    if (L < G * 0.045 || nb < 20) continue;
    // points du bord, hors des bouts et hors du cadre de la photo
    const q = []; let bordAutre = 0, cadre = 0;
    let tx = (P1[0] - P0[0]) / L, ty = (P1[1] - P0[1]) / L;
    // le contour tourne dans le sens des aiguilles d'une montre (y vers le bas) : l'extérieur est à gauche
    let nx = ty, ny = -tx;
    for (let k = i0 + Math.round(nb * 0.06); k <= i1 - Math.round(nb * 0.06); k++) {
      const [x, y] = pts[k % N];
      if (x < 3 || y < 3 || x > W - 4 || y > H - 4) { cadre++; continue; }
      const X = Math.round(x + nx * 4), Y = Math.round(y + ny * 4);
      if (X >= 0 && Y >= 0 && X < W && Y < H && autre[Y * W + X]) bordAutre++;
      q.push([x, y]);
    }
    if (q.length < 15 || cadre > nb * 0.5) continue;
    // droite des moindres carrés, points écartés rejetés
    let c = null, g = q;
    for (let it = 0; it < 3; it++) {
      let mx = 0, my = 0, xx = 0, xy = 0, yy = 0; for (const [x, y] of g) { mx += x; my += y; } mx /= g.length; my /= g.length;
      for (const [x, y] of g) { xx += (x - mx) ** 2; xy += (x - mx) * (y - my); yy += (y - my) ** 2; }
      const t = 0.5 * Math.atan2(2 * xy, xx - yy); let ux = Math.cos(t), uy = Math.sin(t);
      if (ux * tx + uy * ty < 0) { ux = -ux; uy = -uy; }
      c = { mx, my, ux, uy };
      const r = q.map(([x, y]) => Math.abs((x - mx) * uy - (y - my) * ux)), md = Math.max(1, med(r));
      g = q.filter((_, k) => r[k] < 2.5 * md); if (g.length < 10) { g = q; break; }
    }
    tx = c.ux; ty = c.uy; nx = ty; ny = -tx;
    const s0 = (P0[0] - c.mx) * tx + (P0[1] - c.my) * ty, s1 = (P1[0] - c.mx) * tx + (P1[1] - c.my) * ty;
    let q0 = [c.mx + tx * s0, c.my + ty * s0], q1 = [c.mx + tx * s1, c.my + ty * s1];
    const interne = bordAutre > q.length * 0.5;
    if (interne) { lignes.push({ q0, q1, nx, ny, interne: true }); continue; }
    // bande où la profondeur est floue (bas de pente au-dessus du vide, rive) : le vrai bord est dedans
    let large = 0;
    { const l = []; for (let k = 0; k < 24; k++) { const t = (k + 0.5) / 24, x = q0[0] + (q1[0] - q0[0]) * t, y = q0[1] + (q1[1] - q0[1]) * t; let d = 0; while (d < 6 * e) { const X = Math.round(x + nx * (d + e * 0.6)), Y = Math.round(y + ny * (d + e * 0.6)); if (X < 0 || Y < 0 || X >= W || Y >= H || !flou[Y * W + X]) break; d += e / 2; } l.push(d); } large = med(l); }
    const Bi = B, Bo = Math.round(Math.max(B, large ? large + e : 0));
    const r = calerDroite(q0, q1, nx, ny, lab, W, H, Bi, Bo, exclu, large / 2);
    if (r) { q0 = [q0[0] + nx * r.d0, q0[1] + ny * r.d0]; q1 = [q1[0] + nx * r.d1, q1[1] + ny * r.d1]; }
    lignes.push({ q0, q1, nx, ny, sep: r && r.sep, sur: !!(r && r.sur) });
    // applique la droite dans une bande autour du bord
    const L2 = Math.hypot(q1[0] - q0[0], q1[1] - q0[1]), ax = (q1[0] - q0[0]) / L2, ay = (q1[1] - q0[1]) / L2, bx = ay, by = -ax, B2 = B + Math.max(3, Math.round(G * 0.004)), B3 = r ? Math.max(B2, Math.max(r.d0, r.d1) + Bi) : B2;
    const xa = Math.max(0, Math.floor(Math.min(q0[0], q1[0]) - B3 - 1)), xb = Math.min(W - 1, Math.ceil(Math.max(q0[0], q1[0]) + B3 + 1));
    const ya = Math.max(0, Math.floor(Math.min(q0[1], q1[1]) - B3 - 1)), yb = Math.min(H - 1, Math.ceil(Math.max(q0[1], q1[1]) + B3 + 1));
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
      const t = (x - q0[0]) * ax + (y - q0[1]) * ay, d = (x - q0[0]) * bx + (y - q0[1]) * by;
      if (t < 0 || t > L2 || d > B2 || d < -B3) continue;
      const i = y * W + x;
      if (d > 0) { if (!autre[i] && !(fixe && fixe[i])) R[i] = 0; } else if (!exclu[i] && !autre[i]) R[i] = 1;
    }
  }
}

// Zone en forme de quadrilatère (fenêtre de toit, panneau) : elle remplit son enveloppe, qui a quatre coins francs
function quadrilatere(z, W, plein = 0.8) {
  const c = new Map(); for (const i of z) { const y = (i / W) | 0, x = i % W, q = c.get(y); if (!q) c.set(y, [x, x]); else { if (x < q[0]) q[0] = x; if (x > q[1]) q[1] = x; } }
  const p = []; for (const [y, [a, b]] of c) p.push([a, y], [b + 1, y], [a, y + 1], [b + 1, y + 1]);
  p.sort((s, t) => s[0] - t[0] || s[1] - t[1]);
  const cr = (o, s, t) => (s[0] - o[0]) * (t[1] - o[1]) - (s[1] - o[1]) * (t[0] - o[0]), demi = (l) => { const h = []; for (const q of l) { while (h.length > 1 && cr(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } return h.slice(0, -1); };
  let h = [...demi(p), ...demi(p.reverse())];
  const aire = (l) => { let s = 0; for (let i = 0; i < l.length; i++) { const [x, y] = l[i], [u, v] = l[(i + 1) % l.length]; s += x * v - u * y; } return Math.abs(s) / 2; };
  const A = aire(h), dedans = [...c.values()].reduce((s, [a, b]) => s + b + 1 - a, 0);
  while (h.length > 4) { let b = 0, m = Infinity; for (let i = 0; i < h.length; i++) { const v = Math.abs(cr(h[(i + h.length - 1) % h.length], h[i], h[(i + 1) % h.length])); if (v < m) { m = v; b = i; } } h.splice(b, 1); }
  return h.length === 4 && dedans > plein * A && aire(h) > plein * A && z.length > 0.5 * A;
}

// U : toit trouvé par les contours ; panneaux : objets à laisser ; ciel ; lab : couleurs ; V : versants
// → { masques: [{ masque, plan (indice), aire }], lignes }
// Longueur sur largeur d'un morceau
function allongement(z, W) {
  let x = 0, y = 0, xx = 0, yy = 0, xy = 0; const n = z.length;
  for (const i of z) { const u = i % W, v = (i / W) | 0; x += u; y += v; xx += u * u; yy += v * v; xy += u * v; }
  xx = xx / n - (x / n) ** 2; yy = yy / n - (y / n) ** 2; xy = xy / n - (x / n) * (y / n);
  const t = (xx + yy) / 2, d = Math.hypot((xx - yy) / 2, xy); return Math.sqrt((t + d) / Math.max(t - d, 0.1));
}

export function toitParVersants({ U, panneaux, ciel, lab, carte, W, H, V, ressemble }) {
  const N = W * H, { g, w, h, plans } = V, K = plans.length, G = Math.max(W, H);
  const { A, regle } = versantParPixel(V, W, H);
  const parCase = (f) => { for (let y = 0; y < H; y++) { const v = Math.floor((y - g.y0) / g.e); if (v < 0 || v >= h) continue; for (let x = 0; x < W; x++) { const u = Math.floor((x - g.x0) / g.e); if (u >= 0 && u < w) f(y * W + x, v * w + u); } } };
  // cases qui ne sont pas un versant : façade, souche de cheminée, joue de lucarne (seulement les morceaux francs) ;
  // ou bande floue le long d'un bord (la profondeur y passe d'un coup du toit à ce qu'il y a derrière)
  const aut = new Uint8Array(w * h), bande = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (V.lab[i] >= K) { if (V.autres[V.lab[i] - K].n[1] > -0.25) aut[i] = 1; else bande[i] = 1; }
  const franc = dilate(erode(aut, w, h, 2), w, h, 2);
  const toitCase = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) toitCase[i] = V.lab[i] >= 0 && V.lab[i] < K ? 1 : 0;
  const pres = dilate(toitCase, w, h, 1);
  const murs = new Uint8Array(N), flou = new Uint8Array(N), loin = new Uint8Array(N);
  parCase((i, c) => { if (franc[c] && aut[c]) murs[i] = 1; if (bande[c]) flou[i] = 1; if (!pres[c] && !aut[c]) loin[i] = 1; });
  // dans un « panneau », ce qui a la couleur des tuiles à l'ombre est l'ombre d'une cheminée ou d'une lucarne
  if (panneaux) {
    const tout = ressemble(U, true), o = new Uint8Array(N); panneaux = panneaux.slice();
    for (const z of zonesDe(panneaux, W, H, 1)) if (!quadrilatere(z, W)) for (const i of z) o[i] = !murs[i] && tout(i) ? 1 : 0;
    const q = Math.max(2, Math.round(G * 0.003)), f = erode(dilate(o, W, H, q), W, H, q);
    const c = dilate(erode(f, W, H, q), W, H, q);
    for (const z of zonesDe(c, W, H, N * 0.0004)) for (const i of z) panneaux[i] = 0;
  }
  // un « panneau » qui prend presque tout un versant : on y sépare le bleu nuit des panneaux de la teinte des tuiles
  if (panneaux) {
    const total = new Int32Array(K), dans = new Int32Array(K);
    for (let i = 0; i < N; i++) if (A[i] >= 0 && A[i] < K) { total[A[i]]++; if (panneaux[i]) dans[A[i]]++; }
    for (let k = 0; k < K; k++) {
      if (dans[k] < 0.7 * total[k] || dans[k] < N * 0.002) continue;
      const z = []; for (let i = 0; i < N; i++) if (A[i] === k && panneaux[i]) z.push(i);
      let m = [z.map((i) => lab[i * 3 + 2]).sort((p, q) => p - q)].flatMap((l) => [l[(l.length * 0.15) | 0], l[(l.length * 0.85) | 0]]);
      for (let it = 0; it < 8; it++) { const s = [0, 0], n = [0, 0]; for (const i of z) { const v = lab[i * 3 + 2], c = Math.abs(v - m[0]) < Math.abs(v - m[1]) ? 0 : 1; s[c] += v; n[c]++; } m = m.map((v, c) => (n[c] ? s[c] / n[c] : v)); }
      const seuil = (m[0] + m[1]) / 2, bleu = new Uint8Array(N);
      if (m[1] - m[0] > 5) for (const i of z) if (lab[i * 3 + 2] < seuil) bleu[i] = 1;
      const q = Math.max(2, Math.round(G * 0.004)), f = dilate(erode(dilate(erode(bleu, W, H, 1), W, H, q + 1), W, H, 2 * q), W, H, q);
      for (const i of z) panneaux[i] = f[i];
    }
  }
  // bande étroite le long de la limite entre deux versants (zinc d'une noue) : la nouvelle couverture va jusqu'au fond
  const ra = Math.max(3, Math.round(G * 0.008)), surNoue = (z) => {
    const parV = new Int32Array(K), al = allongement(z, W), large = al > 3.5 ? ra + Math.round(1.5 * Math.sqrt(z.length / al)) : 0; let n = 0;
    for (const i of z) for (const j of large ? [i - large, i + large, i - large * W, i + large * W] : [i]) if (A[j] >= 0 && A[j] < K) { parV[A[j]]++; n++; }
    return n > 0 && [...parV].sort((p, q) => q - p)[1] > 0.2 * n;
  };
  if (panneaux) for (const z of zonesDe(panneaux, W, H, 1)) if (z.length < N * 0.01 && surNoue(z)) for (const i of z) { panneaux[i] = 0; U[i] = 1; }
  const R = new Uint8Array(N);
  for (let i = 0; i < N; i++) R[i] = U[i] && !murs[i] && !flou[i] && !loin[i] ? 1 : 0;
  // morceaux du même versant oubliés
  const exclu = new Uint8Array(N);
  for (let i = 0; i < N; i++) exclu[i] = (panneaux && panneaux[i]) || murs[i] || ciel[i] ? 1 : 0;
  const r1 = Math.max(2, Math.round(G * 0.004));
  // pris par un contour, mais hors de tout versant, hors de la carte et d'une autre couleur : planche de lucarne, zinc
  { const tuile = ressemble(U); for (let i = 0; i < N; i++) if (R[i] && A[i] < 0 && carte[i] < 0.45 && !tuile(i)) { R[i] = 0; exclu[i] = 1; } }
  // trous nets laissés par les contours au milieu du toit, à quatre côtés : fenêtres de toit, à garder
  {
    const tuile = ressemble(U);
    const trou = new Uint8Array(N); for (let i = 0; i < N; i++) trou[i] = !U[i] && !exclu[i] && A[i] >= 0 && A[i] < K ? 1 : 0;
    for (const z of zonesDe(trou, W, H, N * 0.0002)) {
      if (z.length > N * 0.03 || z.some((i) => { const x = i % W; return x < 2 || x > W - 3 || i < 2 * W || i > N - 2 * W; })) continue;
      let c = 0; for (const i of z) c += carte[i]; if (c < 0.4 * z.length) continue;
      let bord = 0, toit = 0; for (const i of z) for (const j of [i - 1, i + 1, i - W, i + W]) if (!trou[j]) { bord++; if (U[j]) toit++; }
      if (toit < 0.6 * bord) continue;
      // le zinc d'une noue, pas une fenêtre : on recouvre
      if (surNoue(z)) { for (const i of z) if (!murs[i]) R[i] = 1; continue; }
      let t = new Uint8Array(N); for (const i of z) t[i] = 1;
      if (!quadrilatere(z, W)) {
        // sans ses petites pointes (coin d'un cadre, ombre)
        const r = Math.max(2, Math.round(Math.sqrt(z.length) * 0.08)), o = dilate(erode(t, W, H, r), W, H, r), q = zonesDe(o, W, H, z.length * 0.5)[0];
        // d'une autre couleur que les tuiles : une forme moins nette suffit
        let s = 0; for (const i of z) if (tuile(i)) s++;
        if (!q || !quadrilatere(q, W, s < 0.35 * z.length ? 0.66 : 0.8)) continue;
        t = o;
      }
      const f = erode(dilate(t, W, H, 3), W, H, 3); for (let i = 0; i < N; i++) if (f[i]) exclu[i] = 1;
    }
  }
  for (let k = 0; k < K; k++) {
    const dedans = new Uint8Array(N), manque = new Uint8Array(N); let nd = 0;
    let nk = 0;
    for (let i = 0; i < N; i++) if (A[i] === k) { if (!exclu[i]) nk++; if (R[i]) { dedans[i] = 1; nd++; } else if (!exclu[i]) manque[i] = 1; }
    if (nk < 200) continue;
    // presque rien trouvé par les contours (toit couvert de panneaux) : on part de la carte et du plan
    if (nd < 0.25 * nk) for (let i = 0; i < N; i++) if (manque[i] && carte[i] > 0.6) dedans[i] = 1;
    const st = ressemble(dedans);
    const bon = new Uint8Array(N); for (let i = 0; i < N; i++) bon[i] = manque[i] && st(i) ? 1 : 0;
    const plein = erode(dilate(bon, W, H, r1), W, H, r1); for (let i = 0; i < N; i++) if (!manque[i]) plein[i] = 0;
    const coeur = dilate(erode(plein, W, H, r1), W, H, r1 + 1);
    for (const z of zonesDe(coeur, W, H, N * 0.0006)) for (const i of z) if (plein[i]) R[i] = 1;
    // reste non couvert au milieu du versant et de forme quelconque (mousse, neige, ombre) : ce n'est ni une
    // fenêtre ni un panneau, qui sont des quadrilatères
    const reste = new Uint8Array(N); for (let i = 0; i < N; i++) reste[i] = manque[i] && !R[i] && carte[i] > 0.6 ? 1 : 0;
    const joint = erode(dilate(reste, W, H, 2), W, H, 2);
    for (const z of zonesDe(joint, W, H, 1)) {
      if (z.length > N * 0.00025) {
        if (quadrilatere(z, W)) continue;
        // d'une autre couleur que les tuiles : seulement si c'est vraiment au milieu du toit (sinon : bandeau de lucarne)
        let s = 0, b = 0, t = 0; for (const i of z) { if (st(i)) s++; for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < N && !joint[j]) { b++; if (R[j]) t++; } }
        if (s < 0.5 * z.length && t < 0.75 * b) continue;
      }
      for (const i of z) if (reste[i]) R[i] = 1;
    }
  }
  // pixels sans versant : au plus proche
  const pour = new Int8Array(N).fill(-1);
  let front = [];
  for (let i = 0; i < N; i++) if (R[i] && A[i] >= 0 && A[i] < K) { pour[i] = A[i]; front.push(i); }
  const etendre = (cible, pasMax) => { let f = front; for (let p = 0; p < pasMax && f.length; p++) { const s = []; for (const i of f) { const x = i % W; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && pour[j] < 0 && cible[j]) { pour[j] = pour[i]; s.push(j); } } f = s; } };
  etendre(R, 4000);
  // petits morceaux d'un versant noyés dans un autre : rendus au voisin
  for (let k = 0; k < K; k++) {
    const m = new Uint8Array(N); for (let i = 0; i < N; i++) m[i] = pour[i] === k ? 1 : 0;
    const zs = zonesDe(m, W, H, 1).sort((p, q) => q.length - p.length);
    for (const [rang, z] of zs.entries()) {
      if (z.length > Math.max(N * 0.0025, (zs[0].length || 0) * 0.06) || (rang === 0 && z.length > N * 0.0025)) continue;
      const v = new Map(); for (const i of z) for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < N && pour[j] >= 0 && pour[j] !== k) v.set(pour[j], (v.get(pour[j]) || 0) + 1);
      if (v.size) { const [b] = [...v.entries()].sort((p, q) => q[1] - p[1])[0]; for (const i of z) pour[i] = b; } else if (z.length < N * 0.0012) for (const i of z) { pour[i] = -1; R[i] = 0; }
    }
  }
  // derniers bouts de tuiles au ras des cheminées, des lucarnes et des rives : même couleur, de proche en proche
  for (let k = 0; k < K; k++) {
    const m = new Uint8Array(N); let a = 0; for (let i = 0; i < N; i++) if (R[i] && pour[i] === k) { m[i] = 1; a++; }
    if (a < N * 0.0015) continue;
    const st = ressemble(m), bon = new Uint8Array(N);
    for (let i = 0; i < N; i++) bon[i] = !R[i] && !exclu[i] && (A[i] === k || flou[i]) && st(i) ? 1 : 0;
    front = []; for (let i = 0; i < N; i++) if (m[i]) front.push(i);
    const avant = pour.slice(); etendre(bon, Math.max(5, Math.round(G * 0.014)));
    for (let i = 0; i < N; i++) if (pour[i] === k && avant[i] < 0) R[i] = 1;
  }
  // encoches et fentes refermées (rang d'égout à l'ombre, joint entre deux morceaux)
  const rf = Math.max(3, Math.round(G * 0.0075));
  { const f = erode(dilate(R, W, H, rf), W, H, rf); for (let i = 0; i < N; i++) if (f[i] && !R[i] && !exclu[i] && A[i] >= 0) { R[i] = 1; } }
  front = []; for (let i = 0; i < N; i++) if (pour[i] >= 0) front.push(i);
  etendre(R, 3 * rf);
  // bords droits, versant par versant
  const lignes = plans.map(() => []);
  for (let k = 0; k < K; k++) {
    const m = new Uint8Array(N), autre = new Uint8Array(N); let a = 0;
    for (let i = 0; i < N; i++) if (R[i]) { if (pour[i] === k) { m[i] = 1; a++; } else autre[i] = 1; }
    if (a < N * 0.0015) continue;
    for (const z of zonesDe(m, W, H, N * 0.0015)) {
      const t = new Uint8Array(N); for (const i of z) t[i] = 1;
      redresser(t, R, W, H, lab, autre, exclu, lignes[k], flou, g.e);
    }
    for (let i = 0; i < N; i++) if (!R[i]) pour[i] = -1;
    front = []; for (let i = 0; i < N; i++) if (pour[i] === k) front.push(i);
    etendre(R, Math.round(G * 0.03));
  }
  // bandes minces détachées (dessous de gouttière, planche) : pas des tuiles
  const mince = Math.max(3, Math.round(G * 0.0045));
  for (const z of zonesDe(R, W, H, 1)) {
    const t = new Uint8Array(N); for (const i of z) t[i] = 1;
    if (z.length < N * 0.0015 || !erode(t, W, H, mince).some((v) => v)) for (const i of z) { R[i] = 0; pour[i] = -1; }
  }
  const masques = [];
  for (let k = 0; k < K; k++) {
    const m = new Uint8Array(N); let a = 0;
    for (let i = 0; i < N; i++) if (R[i] && pour[i] === k) { m[i] = 1; a++; }
    if (a > N * 0.0015) masques.push({ masque: m, plan: k, aire: a });
  }
  return { masques, lignes, murs, A, regle, exclu };
}

// Même travail quand on connaît déjà les parties de la maison (js/parties.js) : le toit est donné pixel par pixel, il ne
// reste qu'à le partager entre les versants et à redresser les bords. toit : tuiles à couvrir ; corps : toit avec ses
// cheminées et ses fenêtres ; fixe : tuiles sûres, qu'un bord redressé ne peut pas enlever ; garde : tout ce qui n'est pas de la tuile (murs, gouttières, ciel, arbres, cheminées)
export function toitParParties({ toit, corps, garde, fixe, lab, W, H, V }) {
  V = separerMaisons(V, corps, W, H);
  const N = W * H, { g, plans } = V, K = plans.length, G = Math.max(W, H), { A, regle } = versantParPixel(V, W, H);
  const R = Uint8Array.from(toit), pour = new Int8Array(N).fill(-1), rien = new Uint8Array(N);
  let front = [];
  for (let i = 0; i < N; i++) if (R[i] && A[i] >= 0 && A[i] < K) { pour[i] = A[i]; front.push(i); }
  const etendre = (cible, pasMax) => { let f = front; for (let p = 0; p < pasMax && f.length; p++) { const s = []; for (const i of f) { const x = i % W; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && pour[j] < 0 && cible[j]) { pour[j] = pour[i]; s.push(j); } } f = s; } };
  etendre(R, 4000);
  // petits morceaux d'un versant noyés dans un autre : rendus au voisin
  for (let k = 0; k < K; k++) {
    const m = new Uint8Array(N); for (let i = 0; i < N; i++) m[i] = pour[i] === k ? 1 : 0;
    const zs = zonesDe(m, W, H, 1).sort((p, q) => q.length - p.length);
    for (const [rang, z] of zs.entries()) {
      if (z.length > Math.max(N * 0.0025, (zs[0].length || 0) * 0.06) || (rang === 0 && z.length > N * 0.0025)) continue;
      const v = new Map(); let bord = 0; for (const i of z) for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < N && pour[j] !== k) { bord++; if (pour[j] >= 0) v.set(pour[j], (v.get(pour[j]) || 0) + 1); }
      const [b, n] = [...v.entries()].sort((p, q) => q[1] - p[1])[0] || [-1, 0];
      if (n > 0.25 * bord) for (const i of z) pour[i] = b; else if (z.length < N * 0.0006) for (const i of z) { pour[i] = -1; R[i] = 0; }
    }
  }
  // bande mince tout le long du bas d'un versant : gouttière ou planche d'égout si elle est presque d'aplomb, sinon le bas du
  // même versant, où la profondeur est floue
  for (let k = 0; k < K; k++) {
    const z = []; for (let i = 0; i < N; i++) if (R[i] && pour[i] === k) z.push(i); if (!z.length) continue;
    let sous = 0, cols = 0; const vues = new Uint8Array(W); for (const i of z) if (pour[i - W] !== k) { if (i >= W && pour[i - W] >= 0) sous++; if (!vues[i % W]) { vues[i % W] = 1; cols++; } }
    if (z.length / cols < 0.035 * G && cols > 6 * z.length / cols && sous > 0.6 * cols) {
      if (plans[k].n[1] < 0.3) for (const i of z) { pour[i] = -1; R[i] = 0; garde[i] = 1; }
      else for (const i of z) { let j = i; while (j >= W && pour[j] === k) j -= W; if (pour[j] >= 0) pour[i] = pour[j]; }
    }
  }
  // bords droits, versant par versant
  const lignes = plans.map(() => []);
  for (let k = 0; k < K; k++) {
    const m = new Uint8Array(N), autre = new Uint8Array(N); let a = 0;
    for (let i = 0; i < N; i++) if (R[i]) { if (pour[i] === k) { m[i] = 1; a++; } else autre[i] = 1; }
    if (a < N * 0.0008) continue;
    for (const z of zonesDe(m, W, H, N * 0.0008)) { const t = new Uint8Array(N); for (const i of z) t[i] = 1; redresser(t, R, W, H, lab, autre, garde, lignes[k], rien, g.e, fixe); }
    for (let i = 0; i < N; i++) if (!R[i]) pour[i] = -1;
    front = []; for (let i = 0; i < N; i++) if (pour[i] === k) front.push(i);
    etendre(R, Math.round(G * 0.03));
  }
  const masques = [];
  for (let k = 0; k < K; k++) {
    const m = new Uint8Array(N); let a = 0;
    for (let i = 0; i < N; i++) if (R[i] && pour[i] === k) { m[i] = 1; a++; }
    if (a > N * 0.0008) masques.push({ masque: m, plan: k, aire: a });
  }
  return { masques, lignes, A, regle, V };
}

// Deux toits séparés (maison accolée, corps de ferme) peuvent avoir la même pente : chacun a sa face. V : versants sur la
// grille de profondeur ; un versant en plusieurs morceaux qui ne se touchent pas par le toit devient plusieurs versants
function separerMaisons(V, corps, W, H) {
  const { lab, w, h, g, plans } = V, K = plans.length, c = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = Math.min(W - 1, Math.max(0, Math.round(g.x0 + (x + 0.5) * g.e))), Y = Math.min(H - 1, Math.max(0, Math.round(g.y0 + (y + 0.5) * g.e))); c[y * w + x] = corps[Y * W + X]; }
  const nplans = [], nlab = new Int8Array(w * h).fill(-1), D = V.D;
  for (let k = 0; k < K; k++) {
    const m = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) m[i] = lab[i] === k && c[i] ? 1 : 0;
    // un poteau, une antenne ou une échelle ne sépare rien
    const joint = erode(dilate(m, w, h, 2), w, h, 1), zs = zonesDe(joint, w, h, 1).map((z) => z.filter((i) => m[i])).sort((p, q) => q.length - p.length), n0 = zs.length ? zs[0].length : 0;
    if (!n0) continue;
    const gros = zs.filter((z, r) => !r || (z.length > 0.08 * n0 && z.length > 40)), de = nplans.length;
    for (const z of gros) { const p = gros.length > 1 ? ajuster(D, w, z) || plans[k].p : plans[k].p; for (const i of z) nlab[i] = nplans.length; nplans.push(gros.length > 1 ? { ...plans[k], p, z } : plans[k]); }
    // les cases restantes de ce versant (hors du toit sûr, miettes) vont au morceau le plus proche
    let f = []; for (let i = 0; i < w * h; i++) if (nlab[i] >= de) f.push(i);
    while (f.length) { const s = []; for (const i of f) { const x = i % w; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && nlab[j] < 0 && lab[j] === k) { nlab[j] = nlab[i]; s.push(j); } } f = s; }
  }
  // petit morceau collé à un versant dix fois plus grand (devant de lucarne, bande entre des panneaux et le faîtage) : la
  // profondeur y est peu sûre, il suit le grand
  const taille = nplans.map(() => 0), vers = nplans.map((_, k) => k); for (let i = 0; i < w * h; i++) if (nlab[i] >= 0 && c[i]) taille[nlab[i]]++;
  const ou = (k) => { while (vers[k] !== k) k = vers[k]; return k; };
  for (const k of [...taille.keys()].sort((a, b) => taille[a] - taille[b])) {
    const n = new Map(); let bord = 0;
    for (let i = w; i < w * h - w; i++) if (nlab[i] >= 0 && ou(nlab[i]) === k) for (const o of V4(w)) { const j = i + o, q = nlab[j] < 0 ? -1 : ou(nlab[j]); if (q === k) continue; bord++; if (q >= 0) n.set(q, (n.get(q) || 0) + 1); }
    const [b, l] = [...n.entries()].sort((p, q) => q[1] - p[1])[0] || [-1, 0];
    if (b >= 0 && l > 0.15 * bord && taille[k] < 0.1 * taille[b]) { vers[k] = b; taille[b] += taille[k]; taille[k] = 0; }
  }
  const restants = nplans.map((_, k) => k).filter((k) => ou(k) === k), rang = new Map(restants.map((k, r) => [k, r]));
  for (let i = 0; i < w * h; i++) if (nlab[i] >= 0) nlab[i] = rang.get(ou(nlab[i]));
  for (let i = 0; i < w * h; i++) if (lab[i] >= K) nlab[i] = restants.length + lab[i] - K;
  return { ...V, plans: restants.map((k) => nplans[k]), lab: nlab };
}

// La profondeur ondule autour d'une lucarne ou d'une cheminée et peut couper en deux un versant plat. Pour chaque toit d'un
// seul tenant : si un seul plan explique presque aussi bien la profondeur, c'est un seul versant. num(i) : numéro du toit
// au pixel i de la photo, ou -1 ; abords : points à ne pas croire
export function reunirVersants(V, num, abords, W, H) {
  const { D, w, h, g, cam } = V; let { plans, lab } = V; const K = plans.length, toits = new Map();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = Math.min(H - 1, Math.max(0, Math.round(g.y0 + (y + 0.5) * g.e))) * W + Math.min(W - 1, Math.max(0, Math.round(g.x0 + (x + 0.5) * g.e))), k = num[i], c = y * w + x;
    if (k < 0) continue; const t = toits.get(k) || toits.set(k, { tout: [], sur: [] }).get(k); t.tout.push(c); if (!abords[i] && lab[c] >= 0 && lab[c] < K) t.sur.push(c);
  }
  plans = plans.slice(); lab = lab.slice();
  for (const { tout, sur } of toits.values()) {
    const n = plans.map(() => 0); for (const c of sur) n[lab[c]]++;
    // petit morceau peu tourné (moins de 40°) : il suit le grand
    const chef = n.indexOf(Math.max(...n)); plans.forEach((q, k) => { if (k !== chef && n[k] && n[k] < 0.12 * n[chef] && angle(q.n, plans[chef].n) < 40) { for (const c of tout) if (lab[c] === k) lab[c] = chef; n[k] = 0; } });
    // tache entourée par un seul versant (bosse de la profondeur, ombre) : ce n'est pas un versant
    const tour = plans.map(() => new Map()); for (const c of tout) { const k = lab[c]; if (!(k >= 0 && k < K)) continue; for (const v of [c - 1, c + 1, c - w, c + w]) if (v >= 0 && v < w * h && lab[v] !== k) tour[k].set(lab[v], (tour[k].get(lab[v]) || 0) + 1); }
    plans.forEach((q, k) => { if (!n[k] || k === chef || !tour[k]) return; let s = 0, g = -1; for (const [v, c] of tour[k]) { s += c; if (v >= 0 && v < K && (g < 0 || c > tour[k].get(g))) g = v; } if (g < 0 || n[k] > 0.2 * n[g] || tour[k].get(g) < 0.8 * s) return; for (const c of tout) if (lab[c] === k) lab[c] = g; n[g] += n[k]; n[k] = 0; });
    const gros = n.map((v, k) => k).filter((k) => n[k] > 0.06 * sur.length).sort((a, b) => n[b] - n[a]); if (gros.length < 2 || sur.length < 40) continue;
    let ang = 0; for (const a of gros) for (const b of gros) ang = Math.max(ang, angle(plans[a].n, plans[b].n));
    if (ang > 34) continue;
    // deux vrais versants font un angle franc ; presque parallèles, c'est le même, ou deux toits à peine décalés
    let p = ajuster(D, w, sur); const juste = p && med(sur.map((i) => Math.abs(p[0] * (i % w) + p[1] * ((i / w) | 0) + p[2] - D[i]) / D[i])) < 0.045;
    if (!juste) { if (ang > 22) continue; p = plans[gros[0]].p; }
    const u = plans.length; plans.push({ ...plans[gros[0]], p, z: sur, n: normale(p, cam) });
    for (const c of tout) if (lab[c] >= 0) lab[c] = 64 + u;
  }
  // numéros à la suite, sans les versants vidés ; les façades (après K) gardent leur rang derrière
  const reste = plans.map((_, k) => k).filter((k) => lab.some((l) => l === (k < K ? k : 64 + k))), rang = new Map(reste.map((k, r) => [k, r]));
  lab = lab.map((l) => (l < 0 ? l : l >= 64 ? rang.get(l - 64) : l < K ? rang.get(l) : reste.length + l - K));
  return { ...V, plans: reste.map((k) => plans[k]), lab };
}

// Analyse complète : profondeur D (dw × dh) calculée sur la partie « cadre » [x0, y0, x1, y1] de la photo
export function analyserVersants(D, dw, dh, carte, cadre, W, H, f = 0.8 * Math.max(W, H)) {
  // moitié de la taille : moins de bruit, quatre fois plus vite
  const w = dw >> 1, h = dh >> 1, d = new Float32Array(w * h), T = new Float32Array(w * h);
  const g = { x0: cadre[0], y0: cadre[1], e: (cadre[2] - cadre[0]) / w, ey: (cadre[3] - cadre[1]) / h };
  g.e = (g.e + g.ey) / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = 2 * y * dw + 2 * x; d[y * w + x] = (D[i] + D[i + 1] + D[i + dw] + D[i + dw + 1]) / 4;
    const X = Math.min(W - 1, Math.round(g.x0 + (x + 0.5) * g.e)), Y = Math.min(H - 1, Math.round(g.y0 + (y + 0.5) * g.e));
    T[y * w + x] = carte[Y * W + X];
  }
  const cam = { f: f / g.e, cx: (W / 2 - g.x0) / g.e - 0.5, cy: (H / 2 - g.y0) / g.e - 0.5 };
  const r = trouverVersants(d, w, h, T, cam);
  if (!r.plans.length) return null;
  let lab = partager(d, w, h, T, r, cam);
  // deux versants presque parallèles qui se touchent, sans marche entre eux : le même versant (toit un peu bombé)
  for (let tour = 0; tour < 8; tour++) {
    const K = r.plans.length, contact = new Map(), cases = r.plans.map(() => []);
    for (let i = 0; i < w * h; i++) {
      const a = lab[i]; if (a < 0 || a >= K) continue;
      cases[a].push(i);
      for (const o of [1, w, 2, 2 * w]) { const b = lab[i + o]; if (b >= 0 && b < K && b !== a) { const c = Math.min(a, b) * 64 + Math.max(a, b); contact.set(c, (contact.get(c) || 0) + 0.5); } }
    }
    let best = null;
    for (const [c, l] of contact) {
      const a = c >> 6, b = c & 63, ang = angle(r.plans[a].n, r.plans[b].n), petit = Math.min(cases[a].length, cases[b].length), grand = Math.max(cases[a].length, cases[b].length);
      // deux vrais versants font un angle franc (30° et plus) : un petit morceau à peine tourné par rapport au grand (à côté
      // d'une lucarne, d'une échelle) est une erreur de profondeur, il suit le grand
      const erreur = ang > 15 && ang < 27 && petit < 0.5 * grand;
      if ((ang > 15 && !erreur) || l < Math.max(5, 0.25 * Math.sqrt(petit)) || !petit) continue;
      if (erreur) { if (!best) best = { a, b, ang, z: cases[cases[a].length > cases[b].length ? a : b], p: r.plans[cases[a].length > cases[b].length ? a : b].p }; continue; }
      const z = cases[a].concat(cases[b]), p = ajuster(d, w, z); if (!p) continue;
      const e = z.filter((_, k) => k % 7 === 0).map((i) => Math.abs(p[0] * (i % w) + p[1] * ((i / w) | 0) + p[2] - d[i]) / d[i]);
      if (med(e) > 0.045) continue;
      if (!best || ang < best.ang) best = { a, b, ang, z, p };
    }
    if (!best) break;
    r.plans[best.a] = { p: best.p, z: best.z, n: normale(best.p, cam) }; r.plans.splice(best.b, 1);
    lab = partager(d, w, h, T, r, cam);
  }
  return { ...r, lab, D: d, T, w, h, g, cam, f };
}

// ---------- repère de pose : sens des rangs sur chaque versant ----------

const croix = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const scal = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const unite = (u) => { const l = Math.hypot(...u) || 1; return [u[0] / l, u[1] / l, u[2] / l]; };

// Transformée de Fourier rapide 2D sur place (côté P, puissance de 2)
function fft2(re, im, P, inv) {
  const cos = new Float32Array(P / 2), sin = new Float32Array(P / 2);
  for (let i = 0; i < P / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / P); sin[i] = (inv ? 1 : -1) * Math.sin(2 * Math.PI * i / P); }
  const ligne = (o, pas) => {
    for (let i = 1, j = 0; i < P; i++) { let b = P >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { const p = o + i * pas, q = o + j * pas; let t = re[p]; re[p] = re[q]; re[q] = t; t = im[p]; im[p] = im[q]; im[q] = t; } }
    for (let l = 2; l <= P; l <<= 1) for (let i = 0, d = l >> 1, k = P / l; i < P; i += l) for (let j = 0; j < d; j++) {
      const p = o + (i + j) * pas, q = p + d * pas, c = cos[j * k], s = sin[j * k], x = re[q] * c - im[q] * s, y = re[q] * s + im[q] * c;
      re[q] = re[p] - x; im[q] = im[p] - y; re[p] += x; im[p] += y;
    }
  };
  for (let y = 0; y < P; y++) ligne(y * P, 1);
  for (let x = 0; x < P; x++) ligne(x, P);
}

// Régularité du dessin des tuiles autour de quelques points d'un versant : pour chaque direction (1° par case), le
// dessin se répète-t-il quand on avance dans cette direction ? Fort le long des rangs et le long des colonnes.
function regularites(lum, coeur, W, H) {
  for (const P of [128, 64]) {
    const d = P >> 1, l = [];
    let nb = 0; for (let y = d; y < H - d; y += 8) for (let x = d; x < W - d; x += 8) if (coeur[y * W + x]) nb++;
    const pas = Math.max(d >> 1, Math.round(8 * Math.sqrt(nb / 18)));
    const F = new Float32Array(P); for (let i = 0; i < P; i++) F[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / P);
    for (let yc = d + (pas >> 2); yc < H - d; yc += pas) for (let xc = d + (pas >> 2); xc < W - d; xc += pas) {
      let n = 0; for (let y = -d; y < d; y += 4) for (let x = -d; x < d; x += 4) n += coeur[(yc + y) * W + xc + x];
      if (n < 0.8 * (P / 4) ** 2) continue;
      l.push([xc, yc]);
    }
    if (l.length < 3 && P > 64) continue;
    return l.slice(0, 26).map(([xc, yc]) => {
      const re = new Float32Array(P * P), im = new Float32Array(P * P);
      let m = 0, n = 0; for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) { const i = (yc + y - d) * W + xc + x - d; if (coeur[i]) { m += lum[i]; n++; } } m /= n;
      // plan moyen retiré (dégradé de lumière)
      let sx = 0, sy = 0, xx = 0; for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) { const i = (yc + y - d) * W + xc + x - d; if (coeur[i]) { sx += (x - d) * (lum[i] - m); sy += (y - d) * (lum[i] - m); xx += (x - d) ** 2; } }
      for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) { const i = (yc + y - d) * W + xc + x - d; if (coeur[i]) re[y * P + x] = Math.max(-40, Math.min(40, lum[i] - m - (sx * (x - d) + sy * (y - d)) / xx)) * F[x] * F[y]; }
      fft2(re, im, P, false);
      // les très grandes taches (mousse, ombres) ne comptent pas
      for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) { const i = y * P + x, u = Math.min(x, P - x), v = Math.min(y, P - y), r = Math.hypot(u, v), g = r < 2.5 ? 0 : 1; re[i] = g * (re[i] * re[i] + im[i] * im[i]); im[i] = 0; }
      fft2(re, im, P, true);
      const z = re[0] || 1, M = new Float32Array(180), ac = (x, y) => { const x0 = Math.floor(x), y0 = Math.floor(y), a = x - x0, b = y - y0, q = (u, v) => re[((v + P) % P) * P + ((u + P) % P)] / z; return (q(x0, y0) * (1 - a) + q(x0 + 1, y0) * a) * (1 - b) + (q(x0, y0 + 1) * (1 - a) + q(x0 + 1, y0 + 1) * a) * b; };
      const w = (k) => { const t = k / P; return Math.max(0.15, ((1 - t) * (2 + Math.cos(2 * Math.PI * t)) + 1.5 / Math.PI * Math.sin(2 * Math.PI * t)) / 3); }; // perte due à la fenêtre
      let moy = 0;
      for (let t = 0; t < 180; t++) {
        const c = Math.cos(t * Math.PI / 180), s = Math.sin(t * Math.PI / 180); let av = 1, bas = false, b = -1, som = 0, nb2 = 0;
        for (let k = 2; k <= P * 0.42; k++) { const v = ac(k * c, k * s) / (w(k * Math.abs(c)) * w(k * Math.abs(s))); if (!bas && v > av) bas = true; if (bas && v > b) b = v; if (k > 5) { som += v; nb2++; } av = v; }
        M[t] = Math.max(b, som / nb2, 0); moy += M[t] / 180;
      }
      for (let t = 0; t < 180; t++) M[t] = Math.min(1, M[t]) - moy;
      return { x: xc, y: yc, M };
    });
  }
  return [];
}

// Pour chaque versant : plan recalé et direction des rangs, d'après les bords (égout, faîtage, rives) et le dessin des
// tuiles en place (leurs traits sont parallèles ou perpendiculaires aux rangs, une fois vus dans le plan du toit).
// → [{ n, d, r, s, coins, ech }] : r le long des rangs, s vers l'égout, coins du rectangle posé sur la photo
// (faîtage gauche, faîtage droite, égout droite, égout gauche), L × R ses côtés dans l'unité de la profondeur
export function reperesVersants({ lum, W, H, V, masques, lignes }) {
  const N = W * H, cx = W / 2, cy = H / 2;
  const G = Math.max(W, H), RAD = Math.PI / 180;
  const verticale = (incl, roulis) => [Math.sin(roulis * RAD) * Math.cos(incl * RAD), -Math.cos(roulis * RAD) * Math.cos(incl * RAD), Math.sin(incl * RAD)];
  // 1. sur chaque versant, les directions des traits (dessin des tuiles et bords), vues dans plusieurs plans voisins
  const L = masques.map(({ masque, plan, aire }) => {
    const p = planPhoto(V.plans[plan].p, V.g);
    // corps du versant : sans les morceaux détachés (toit d'à côté dans le même plan)
    const zs = zonesDe(masque, W, H, 1).sort((a, b) => b.length - a.length), corps = new Uint8Array(N);
    for (const z of zs) if (z.length > 0.6 * zs[0].length) for (const i of z) corps[i] = 1;
    const coeur = erode(corps, W, H, Math.max(3, Math.round(G * 0.006)));
    let nb = 0, mx = 0, my = 0;
    for (let i = 0; i < N; i++) if (corps[i]) { nb++; mx += i % W; my += (i / W) | 0; }
    mx /= nb; my /= nb;
    const tr = [], pas = Math.max(1, Math.round(Math.sqrt(nb / 14000)));
    for (let y = 2; y < H - 2; y += pas) for (let x = 2; x < W - 2; x += pas) {
      const i = y * W + x; if (!coeur[i]) continue;
      const gx = lum[i + 1] - lum[i - 1] + 0.5 * (lum[i + 1 - W] - lum[i - 1 - W] + lum[i + 1 + W] - lum[i - 1 + W]);
      const gy = lum[i + W] - lum[i - W] + 0.5 * (lum[i + W - 1] - lum[i - W - 1] + lum[i + W + 1] - lum[i - W + 1]);
      const g = Math.hypot(gx, gy); if (g > 4) tr.push([x, y, -gy / g, gx / g, Math.min(g, 60)]);
    }
    tr.sort((a, b) => b[4] - a[4]); tr.length = Math.min(tr.length, 3000);
    let ptr = 0; for (const t of tr) ptr += t[4];
    const bords = (lignes[plan] || []).filter((l) => !l.interne).map((l) => ({ k: l.sur ? 1 : 0.6, x: (l.q0[0] + l.q1[0]) / 2, y: (l.q0[1] + l.q1[1]) / 2, l: Math.hypot(l.q1[0] - l.q0[0], l.q1[1] - l.q0[1]), tx: l.q1[0] - l.q0[0], ty: l.q1[1] - l.q0[1] }));
    let lt = 0; for (const b of bords) lt += b.l;
    // coordonnées en part du grand côté de la photo ; la focale (« f », même unité) est cherchée plus loin
    const lot = (l, tot) => { const T = l.map(([x, y, tx, ty, g]) => [(x - cx) / G, (y - cy) / G, tx, ty, g / (tot || 1)]);
      for (const b of bords) T.push([(b.x - cx) / G, (b.y - cy) / G, b.tx / b.l, b.ty / b.l, 1.2 * b.k * b.l / Math.max(lt, G * 0.3)]);
      const X = new Float32Array(T.length * 5); T.forEach((t, i) => X.set(t, i * 5)); return X; };
    const rare = tr.filter((_, i) => i % 4 === 0), X = [lot(rare, rare.reduce((q, t) => q + t[4], 0)), lot(tr, ptr)];
    // quelques points du contour : un plan vu par la tranche (ou qui passe derrière l'appareil) est refusé
    const c = contour(corps, W, H), tour = c.filter((_, i) => i % Math.max(1, Math.round(c.length / 24)) === 0).map(([x, y]) => [(x - cx) / G, (y - cy) / G]);
    // plan estimé, vu avec la focale f, penché de a et b degrés ; deviné trop rasant, il est d'abord redressé vers l'appareil
    const vers = unite([(mx - cx) / G, (my - cy) / G, 1]), rasante = (n, f) => Math.min(...tour.map(([x, y]) => (n[0] * x + n[1] * y + n[2] * f) / Math.hypot(x, y, f)));
    const base = (f) => { let n0 = unite([f * G * p[0], f * G * p[1], en(p, cx, cy)]); if (rasante(n0, f) < 0.05) for (let t = 0; t < 30 && rasante(n0, f) < 0.1; t++) n0 = unite(n0.map((v, k) => v + 0.05 * vers[k])); const e1 = unite(croix(n0, [0, 0, 1])), e2 = croix(n0, e1); return (a, b) => unite([0, 1, 2].map((k) => n0[k] + Math.tan(a * RAD) * e1[k] + Math.tan(b * RAD) * e2[k])); };
    const reg = regularites(lum, coeur, W, H).map((o) => ({ x: (o.x - cx) / G, y: (o.y - cy) / G, M: o.M }));
    return { plan, corps, aire, p, mx, my, X, reg, tour, base, poids: Math.sqrt(aire) };
  });
  // accord des traits avec un plan n et un sens des rangs r : chaque trait doit suivre, sur la photo, la direction des
  // rangs ou celle des colonnes à cet endroit (à moins de 3 degrés)
  const TOL = Math.sin(3 * RAD) ** 2;
  const accord = (q, f, n, r, fin) => {
    let v0 = 1e9; for (const [x, y] of q.tour) { const v = (n[0] * x + n[1] * y + n[2] * f) / Math.sqrt(x * x + y * y + f * f); if (v < v0) v0 = v; }
    if (v0 < 0.05) return 0;
    const s = croix(n, r), X = q.X[fin ? 1 : 0], r0 = r[0] * f, r1 = r[1] * f, r2 = r[2], s0 = s[0] * f, s1 = s[1] * f, s2 = s[2]; let A = 0, B = 0;
    for (let i = 0; i < X.length; i += 5) {
      const x = X[i], y = X[i + 1], tx = X[i + 2], ty = X[i + 3];
      const ax = r0 - r2 * x, ay = r1 - r2 * y, bx = s0 - s2 * x, by = s1 - s2 * y;
      const a = (ax * ty - ay * tx) ** 2 / (ax * ax + ay * ay), b = (bx * ty - by * tx) ** 2 / (bx * bx + by * by);
      if (a < TOL && a <= b) A += X[i + 4] * (1 - a / TOL); else if (b < TOL) B += X[i + 4] * (1 - b / TOL);
    }
    A = Math.max(0, A - 0.02); B = Math.max(0, B - 0.02);
    let R = 0; const lire = (M, u, v) => { let t = Math.atan2(v, u) / RAD; if (t < 0) t += 180; const k = Math.floor(t), a = t - k; return M[k % 180] * (1 - a) + M[(k + 1) % 180] * a; };
    for (const o of q.reg) R += lire(o.M, r0 - r2 * o.x, r1 - r2 * o.y) + 0.8 * lire(o.M, s0 - s2 * o.x, s1 - s2 * o.y);
    return A + 0.6 * B + Math.sqrt(A * B) + (q.reg.length ? 2 * R / q.reg.length : 0);
  };
  const sens = (n, haut, t) => { const r = unite(croix(n, haut)); if (!t) return r; const s = croix(n, r), c = Math.cos(t * RAD), d = Math.sin(t * RAD); return unite([0, 1, 2].map((k) => c * r[k] + d * s[k])); };
  const essai = (q, f, pencher, a, b, haut, t = 0, fin = false) => { const n = pencher(a, b), r = sens(n, haut, t); return { a, b, t, n, r, w: accord(q, f, n, r, fin) - 0.002 * (a * a + b * b) - 0.004 * t * t }; };
  // 2. focale et verticale sont les mêmes pour tous les versants : celles qui mettent le plus de traits d'accord
  const disque = (pas, max) => { const l = []; for (let a = -max; a <= max; a += pas) for (let b = -max; b <= max; b += pas) if (Math.hypot(a, b) <= max + 0.1) l.push([a, b]); return l; };
  let poids = 0; for (const q of L) poids += q.poids;
  const juger = (f, incl, roulis, grille, ps) => {
    const haut = verticale(incl, roulis); let s = 0;
    const ch = L.map((q, k) => { let m = null; for (const [a, b] of grille) { const e = essai(q, f, ps[k], a, b, haut); if (!m || e.w > m.w) m = e; } s += q.poids * m.w; return m; });
    return { s: s / poids - 0.00008 * (incl - 8) ** 2 - 0.0008 * roulis * roulis - 0.15 * Math.log(f / 0.8) ** 2, f, incl, roulis, ch, haut, ps };
  };
  let V0 = null; const g1 = disque(4, 12), g2 = disque(3, 12);
  for (const f of [0.65, 0.8, 1, 1.3, 1.7, 2.3]) { const ps = L.map((q) => q.base(f)); for (let incl = -24; incl <= 42; incl += 6) for (const roulis of [-3, 0, 3]) { const e = juger(f, incl, roulis, g1, ps); if (!V0 || e.s > V0.s) V0 = e; } }
  for (const [df, di] of [[1.12, 3], [1.06, 1.5]]) { const c = V0; V0 = juger(c.f, c.incl, c.roulis, g2, c.ps); for (const k of [1 / df, 1, df]) { const f = c.f * k, ps = L.map((q) => q.base(f)); for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) { const e = juger(f, c.incl + i * di, c.roulis + j * di / 2, g2, ps); if (e.s > V0.s) V0 = e; } } }
  const { haut } = V0, f = V0.f * G, ray = (x, y) => [(x - cx) / f, (y - cy) / f, 1];
  // 3. plan et sens des rangs de chaque versant, affinés
  return L.map((q) => {
    const iq = L.indexOf(q); let m = V0.ch[iq]; m = essai(q, V0.f, V0.ps[iq], m.a, m.b, haut, 0, true);
    for (const pas of [2, 1.5, 1, 0.5, 0.5]) {
      let o = m;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const e = essai(q, V0.f, V0.ps[iq], m.a + i * pas, m.b + j * pas, haut, m.t + k * pas, true); if (e.w > o.w) o = e; }
      m = o;
    }
    // le plan passe par le même point au centre du versant
    const Z = 1 / Math.max(1e-6, en(q.p, q.mx, q.my)), P0 = ray(q.mx, q.my).map((k) => k * Z);
    const poser = (n, r) => {
      const s = croix(n, r), d = scal(n, P0);
      const sur = (x, y) => { const u = ray(x, y), z = d / scal(n, u); if (!(z > 0)) return null; const P = [u[0] * z - P0[0], u[1] * z - P0[1], z - P0[2]]; return [scal(P, r), scal(P, s)]; };
      const xs = [], ys = [], ws = [];
      for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (q.corps[y * W + x]) { const c = sur(x + 0.5, y + 0.5); if (c) { xs.push(c[0]); ys.push(c[1]); ws.push(scal(n, ray(x, y)) / d); } }
      xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
      const x0 = xs[(xs.length * 0.002) | 0], x1 = xs[(xs.length * 0.998) | 0], y0 = ys[(ys.length * 0.002) | 0], y1 = ys[(ys.length * 0.998) | 0];
      // tuiles bien plus grosses à un bout qu'à l'autre : plan mal deviné, on ne s'en sert pas
      ws.sort((a, b) => a - b); const etire = (ws[(ws.length * 0.95) | 0] / ws[(ws.length * 0.05) | 0]) ** 1.5;
      const photo = (a, b) => { const P = [0, 1, 2].map((k) => P0[k] + a * r[k] + b * s[k]); return P[2] > 0.02 * Z ? [cx + f * P[0] / P[2], cy + f * P[1] / P[2]] : null; };
      const coins = [photo(x0, y0), photo(x1, y0), photo(x1, y1), photo(x0, y1)];
      return { plan: q.plan, n, r, s, haut, sur, versPhoto: photo, x0, x1, y0, y1, P0, d, f, incl: V0.incl, roulis: V0.roulis, note: m.w, ecart: Math.hypot(m.a, m.b), coins: etire < 6.5 && coins.every((c) => c) ? coins : null, L: x1 - x0, R: y1 - y0, distance: Z };
    };
    // versant deviné trop en biais : il est redressé petit à petit vers l'appareil, juste assez pour y poser des tuiles
    const rep = poser(m.n, m.r), face = unite(ray(q.mx, q.my)); let n = m.n, essaiDroit = rep;
    for (let t = 0; t < 14 && !essaiDroit.coins; t++) { n = unite(n.map((v, k) => v + 0.05 * face[k])); essaiDroit = poser(n, sens(n, haut, m.t)); }
    return essaiDroit.coins ? essaiDroit : rep;
  });
}

// Arêtes à couvrir de tuiles faîtières ou à marquer : faîtage (bord haut), arêtier (arête sortante entre deux versants,
// ou bord en biais contre le ciel), noue (arête rentrante), rive (bord de côté). p, q : bouts sur la photo ;
// dp, dq : pixels par unité de longueur à chaque bout ; long : longueur dans la même unité que L et R des repères
export function aretesVersants({ W, H, masques, lignes, regle, ciel, reperes }) {
  const N = W * H, G = Math.max(W, H), cx = W / 2, cy = H / 2, out = [];
  const qui = new Int8Array(N).fill(-1); masques.forEach(({ masque }, k) => { for (let i = 0; i < N; i++) if (masque[i]) qui[i] = k; });
  const lire = (x, y) => { x = Math.round(x); y = Math.round(y); return x < 0 || y < 0 || x >= W || y >= H ? -2 : qui[y * W + x]; };
  const point = (q, [x, y]) => { const u = [(x - cx) / q.f, (y - cy) / q.f, 1], z = q.d / scal(q.n, u); return { P: u.map((k) => k * z), z, dens: q.f / z }; };
  const ajouter = (type, k, p, q, autre = -1) => {
    const a = point(reperes[k], p), b = point(reperes[k], q); if (!(a.z > 0) || !(b.z > 0) || Math.max(a.z, b.z) > 6 * Math.min(a.z, b.z)) return;
    out.push({ type, versant: k, autre, p, q, dp: a.dens, dq: b.dens, long: Math.hypot(...a.P.map((v, i) => v - b.P[i])) });
  };
  // 1. entre deux versants
  const indice = new Map(masques.map((m, k) => [m.plan, k]));
  for (const [c, l] of regle) {
    const a = indice.get(c >> 6), b = indice.get(c & 63);
    if (a === undefined || b === undefined || !reperes[a].coins || !reperes[b].coins) continue;
    // partie de la droite qui a bien les deux versants de part et d'autre
    const dd = Math.max(3, G * 0.005); let t0 = null, t1 = null, trou = 0;
    for (let t = l.t0; t <= l.t1; t += 1) { const x = l.x + l.ux * t, y = l.y + l.uy * t, u = lire(x + l.nx * dd, y + l.ny * dd), v = lire(x - l.nx * dd, y - l.ny * dd); if ((u === b && v === a) || (u === a && v === b)) { if (t0 === null) t0 = t; t1 = t; } else trou++; }
    if (t0 === null || t1 - t0 < G * 0.03) continue;
    const A = reperes[a], B = reperes[b];
    // arête sortante : les deux versants tombent de part et d'autre, chacun est sous le plan de l'autre
    const e = scal(A.n, [0, 1, 2].map((i) => B.P0[i] - A.P0[i])) + scal(B.n, [0, 1, 2].map((i) => A.P0[i] - B.P0[i]));
    // un arêtier ou un faîtage est droit jusqu'au bord du toit ; une noue s'arrête où un des deux versants s'arrête
    const libre = (t) => { const x = l.x + l.ux * t, y = l.y + l.uy * t; return lire(x + l.nx * 2, y + l.ny * 2) >= 0 || lire(x - l.nx * 2, y - l.ny * 2) >= 0; };
    if (e > 0) { for (let k = 0; k < G * 0.03 && libre(t0 - 1); k++) t0--; for (let k = 0; k < G * 0.03 && libre(t1 + 1); k++) t1++; }
    const p = [l.x + l.ux * t0, l.y + l.uy * t0], q = [l.x + l.ux * t1, l.y + l.uy * t1];
    const dir = unite(croix(A.n, B.n)), plat = Math.abs(scal(dir, A.haut)) < 0.17;
    ajouter(e > 0 ? (plat ? 'faitage' : 'aretier') : 'noue', a, p, q, b);
  }
  // 2. bords du toit
  masques.forEach(({ plan }, k) => {
    const q = reperes[k]; if (!q.coins) return;
    const L = q.x1 - q.x0, R = q.y1 - q.y0;
    for (const l of lignes[plan] || []) {
      if (l.interne) continue;
      const a = q.sur(...l.q0), b = q.sur(...l.q1); if (!a || !b) continue;
      const dx = b[0] - a[0], dy = b[1] - a[1], long = Math.hypot(dx, dy), ang = Math.atan2(Math.abs(dy), Math.abs(dx)) * 180 / Math.PI, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      let dehors = 0, air = 0, n = 0; const dd = Math.max(5, G * 0.008);
      for (let t = 0.1; t < 0.95; t += 0.1) { const x = Math.round(l.q0[0] + (l.q1[0] - l.q0[0]) * t + l.nx * dd), y = Math.round(l.q0[1] + (l.q1[1] - l.q0[1]) * t + l.ny * dd); if (x < 0 || y < 0 || x >= W || y >= H) continue; n++; if (qui[y * W + x] < 0) dehors++; if (ciel[y * W + x]) air++; }
      if (n < 4 || dehors < 0.7 * n) continue;
      const c = q.sur((l.q0[0] + l.q1[0]) / 2 + l.nx * dd, (l.q0[1] + l.q1[1]) / 2 + l.ny * dd); if (!c) continue;
      const versHaut = c[1] < m[1];
      if (ang < 14 && versHaut && long > 0.08 * L && (m[1] < q.y0 + 0.14 * R || air > 0.6 * n)) ajouter('faitage', k, l.q0, l.q1);
      else if (ang >= 20 && ang < 72 && versHaut && air > 0.6 * n && long > 0.15 * R) ajouter('aretier', k, l.q0, l.q1);
      else if (ang >= 76 && long > 0.2 * R && (m[0] < q.x0 + 0.12 * L || m[0] > q.x1 - 0.12 * L)) ajouter('rive', k, l.q0, l.q1);
      if (out.length && out[out.length - 1].p === l.q0) Object.assign(out[out.length - 1], { nx: l.nx, ny: l.ny, bord: true });
    }
  });
  return out;
}

// Bords calés sur le sens des rangs : l'égout et le faîtage sont des droites parallèles aux rangs, les rives sont
// perpendiculaires. Une fois le repère du versant connu, chaque bord dentelé est remplacé par cette droite, placée là
// où la photo change de couleur. Modifie les masques.
export function calerBords({ W, H, masques, reperes, lab, exclu, ciel, murs, ressemble }) {
  const N = W * H, G = Math.max(W, H), qui = new Int8Array(N).fill(-1);
  masques.forEach(({ masque }, k) => { for (let i = 0; i < N; i++) if (masque[i]) qui[i] = k; });
  masques.forEach((m, k) => {
    const q = reperes[k]; if (!q.coins) return;
    const L = q.x1 - q.x0, R = q.y1 - q.y0, tuile = ressemble(m.masque);
    for (const cote of ['bas', 'haut', 'gauche', 'droite']) {
      const vert = cote === 'bas' || cote === 'haut', sg = cote === 'bas' || cote === 'droite' ? 1 : -1;
      const u0 = vert ? q.x0 : q.y0, LU = vert ? L : R, LT = vert ? R : L;
      const versP = (u, t) => q.versPhoto(...(vert ? [u, sg * t] : [sg * t, u]));
      // pixels du versant et de ses abords, dans le repère [le long du bord, vers le dehors]
      const large = dilate(m.masque, W, H, Math.round(G * 0.02)), pts = []; let aire = 0;
      for (let i = 0; i < N; i++) if (large[i]) { const c = q.sur((i % W) + 0.5, ((i / W) | 0) + 0.5); if (c) pts.push(i, vert ? c[0] : c[1], sg * (vert ? c[1] : c[0])); if (m.masque[i]) aire++; }
      const nb = Math.max(20, Math.min(260, Math.round(Math.sqrt(aire) / 2))), fin = new Float32Array(nb).fill(-1e9), der = new Int32Array(nb).fill(-1);
      const case_ = (u) => Math.floor((u - u0) / LU * nb);
      for (let j = 0; j < pts.length; j += 3) { const i = pts[j]; if (!m.masque[i]) continue; const b = case_(pts[j + 1]); if (b < 0 || b >= nb) continue; if (pts[j + 2] > fin[b]) { fin[b] = pts[j + 2]; der[b] = i; } }
      // cases où ce qui suit n'est ni un autre versant, ni un objet gardé, ni le bord de la photo
      const libre = new Uint8Array(nb); let nl = 0;
      for (let b = 0; b < nb; b++) {
        if (der[b] < 0) continue;
        const x = der[b] % W, y = (der[b] / W) | 0; if (x < 4 || y < 4 || x > W - 5 || y > H - 5) continue;
        const o = versP(u0 + (b + 0.5) / nb * LU, fin[b] + 0.012 * LT); if (!o) continue;
        const d = Math.hypot(o[0] - x, o[1] - y) || 1, e = Math.max(3, G * 0.005), X = Math.round(x + (o[0] - x) / d * e), Y = Math.round(y + (o[1] - y) / d * e);
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const i = Y * W + X; if ((qui[i] >= 0 && qui[i] !== k) || (exclu[i] && !ciel[i] && !murs[i])) continue;
        // devant le ciel, la silhouette est déjà nette : rien à couper (finirCiel comble jusqu'au ciel)
        if (ciel[i]) continue;
        libre[b] = 1; nl++;
      }
      if (nl < nb * 0.1) continue;
      const tol = 0.022 * LT;
      // coupe ce qui dépasse la droite t et comble ce qui manque, dans la case b
      const but = new Float32Array(nb).fill(NaN);
      for (let tour = 0; tour < 3; tour++) {
        let best = null;
        for (let b = 0; b < nb; b++) if (libre[b]) { let n = 0, s = 0; for (let c = 0; c < nb; c++) if (libre[c] && Math.abs(fin[c] - fin[b]) < tol) { n++; s += fin[c]; } if (!best || n > best.n) best = { n, t: s / n }; }
        if (!best || best.n < Math.max(nb * 0.12, 6) || (vert ? false : best.n < nb * 0.3)) break;
        // étendue du bord, puis position exacte lue sur la photo
        let b0 = nb, b1 = -1; for (let b = 0; b < nb; b++) if (libre[b] && Math.abs(fin[b] - best.t) < tol) { b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
        let t = best.t;
        const p = versP(u0 + b0 / nb * LU, t), r = versP(u0 + (b1 + 1) / nb * LU, t), c = versP(u0 + (b0 + b1 + 1) / 2 / nb * LU, t), d = versP(u0 + (b0 + b1 + 1) / 2 / nb * LU, t + 0.05 * LT);
        if (p && r && c && d) {
          const l = Math.hypot(r[0] - p[0], r[1] - p[1]) || 1; let nx = (r[1] - p[1]) / l, ny = -(r[0] - p[0]) / l; if (nx * (d[0] - c[0]) + ny * (d[1] - c[1]) < 0) { nx = -nx; ny = -ny; }
          const parPx = 0.05 * LT / Math.max(0.5, Math.abs(nx * (d[0] - c[0]) + ny * (d[1] - c[1]))), B = Math.max(4, Math.round(G * 0.006));
          if (l > G * 0.03) { const a = calerDroite(p, r, nx, ny, lab, W, H, B, B, exclu, 0); if (a && a.sep > 1.3) t += (a.d0 + a.d1) / 2 * parPx; }
          // il reste de la tuile juste après : le bord est plus loin
          for (let pas = 0, o = (t - best.t) / parPx + 1.5; pas < B; pas++, o++) {
            let nt = 0, n = 0; for (let e = 0; e <= 60; e++) { const X = Math.round(p[0] + (r[0] - p[0]) * e / 60 + nx * o), Y = Math.round(p[1] + (r[1] - p[1]) * e / 60 + ny * o); if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const i = Y * W + X; if (exclu[i] && !murs[i]) continue; n++; if (tuile(i)) nt++; }
            if (n < 15 || nt < 0.6 * n) break; t += parPx;
          }
          const marge = Math.max(0.06 * LT, 3 * parPx);
          for (let b = b0; b <= b1; b++) { if (libre[b] && Math.abs(fin[b] - best.t) <= marge) but[b] = t; }
        }
        for (let b = 0; b < nb; b++) if (b >= b0 && b <= b1 && Math.abs(fin[b] - best.t) < 0.06 * LT) libre[b] = 0;
      }
      // petits écarts restants entre deux parties du même bord, ou à son bout : même droite
      if (vert) for (let b = 0; b < nb; b++) if (libre[b]) {
        let c = b; while (c < nb && (libre[c] || der[c] < 0)) c++;
        const g = b > 0 ? but[b - 1] : NaN, d = c < nb ? but[c] : NaN, t = Number.isNaN(g) ? d : g;
        if (!Number.isNaN(t) && c - b < 0.3 * nb) for (let e = b; e < c; e++) if (libre[e]) { const v = fin[e] - t; if (v > 0 ? v < 0.2 * LT : v > -0.08 * LT) but[e] = t; }
        b = c;
      }
      for (let j = 0; j < pts.length; j += 3) {
        const b = case_(pts[j + 1]); if (b < 0 || b >= nb || Number.isNaN(but[b])) continue;
        const i = pts[j], T = pts[j + 2];
        if (T > but[b]) { if (m.masque[i] && T <= fin[b] + 1e-9) { m.masque[i] = 0; qui[i] = -1; } } else if (!m.masque[i] && T > fin[b] && qui[i] < 0 && !exclu[i]) { m.masque[i] = 1; qui[i] = k; }
      }
    }
    let a = 0; for (let i = 0; i < N; i++) a += m.masque[i]; m.aire = a;
  });
}

// Entre le versant et le ciel, une bande mince ou de la couleur des tuiles est encore du toit (faîtière, rive,
// arêtier) : on la recouvre jusqu'au ciel. Une cheminée ou un arbre dépasse plus et n'a pas cette couleur.
export function finirCiel({ W, H, masques, ciel, exclu, ressemble }) {
  const N = W * H, G = Math.max(W, H), r = Math.max(4, Math.round(G * 0.014)), mince = Math.max(3, Math.round(G * 0.004)), qui = new Int8Array(N).fill(-1);
  masques.forEach(({ masque }, k) => { for (let i = 0; i < N; i++) if (masque[i]) qui[i] = k; });
  // distance au ciel et au toit, de proche en proche
  const loin = (depart, passe) => { const d = new Uint8Array(N).fill(255); let f = []; for (let i = 0; i < N; i++) if (depart(i)) { d[i] = 0; f.push(i); } for (let p = 1; p <= r && f.length; p++) { const s = []; for (const i of f) { const x = i % W; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && d[j] === 255 && passe(j)) { d[j] = p; s.push(j); } } f = s; } return d; };
  const bord = (i) => !ciel[i] && qui[i] < 0 && !exclu[i], dc = loin((i) => ciel[i], bord), dt = loin((i) => qui[i] >= 0, bord);
  const tout = new Uint8Array(N); for (let i = 0; i < N; i++) tout[i] = qui[i] >= 0 ? 1 : 0;
  const tuile = ressemble(tout), ajout = new Uint8Array(N); let front = [];
  for (let i = 0; i < N; i++) if (dc[i] && dt[i] && (dc[i] + dt[i] <= mince || (dc[i] + dt[i] <= r && tuile(i)))) ajout[i] = 1;
  for (let i = 0; i < N; i++) if (qui[i] >= 0) front.push(i);
  while (front.length) { const s = []; for (const i of front) { const x = i % W; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && ajout[j] && qui[j] < 0) { qui[j] = qui[i]; masques[qui[i]].masque[j] = 1; masques[qui[i]].aire++; s.push(j); } } front = s; }
}

// Petits trous et restes de tuiles une fois les bords calés : un trou minuscule au milieu du toit n'est rien de
// précis (éclat de lumière, bout de zinc) ; juste sous le bord du bas, ce qui a la
// couleur des anciennes tuiles en est encore (vers le bas seulement : sur le côté, ce serait une cheminée en briques)
export function finirRestes({ W, H, masques, ciel, exclu, murs, ressemble }) {
  const N = W * H, G = Math.max(W, H), qui = new Int8Array(N).fill(-1), tout = new Uint8Array(N);
  masques.forEach(({ masque }, k) => { for (let i = 0; i < N; i++) if (masque[i]) { qui[i] = k; tout[i] = 1; } });
  const tuile = ressemble(tout), mettre = (i, k) => { qui[i] = k; tout[i] = 1; masques[k].masque[i] = 1; masques[k].aire++; };
  let front = []; for (let i = 0; i < N; i++) if (tout[i]) front.push(i);
  for (let p = 0, pas = Math.max(3, Math.round(G * 0.008)); p < pas; p++) {
    const s = []; for (const i of front) { const j = i + W; if (j < N && !tout[j] && !ciel[j] && !(exclu[j] && !murs[j]) && tuile(j)) { mettre(j, qui[i]); s.push(j); } }
    front = s;
  }
  for (const z of zonesDe(inverse01(tout), W, H, 1)) {
    if (z.length > N * 0.004) continue;
    let bord = false, k = -1, t = 0; for (const i of z) { const x = i % W; if (x < 1 || x > W - 2 || i < W || i >= N - W) { bord = true; break; } if (tuile(i)) t++; if (tout[i - 1]) k = qui[i - 1]; }
    if (!bord && k >= 0 && (z.length < N * 0.00015 || t > 0.6 * z.length)) for (const i of z) mettre(i, k);
  }
}

// Dernier liseré de vieilles tuiles : sur quelques pixels autour des masques, ce qui est plus proche de la couleur des
// anciennes tuiles que de ce qu'il y a derrière (pixels mélangés, joint au ras d'une gouttière ou d'une fenêtre)
export function finirLisere({ W, H, masques, ciel, lab }) {
  const N = W * H, G = Math.max(W, H), pas = Math.max(2, Math.round(G / 450)), qui = new Int8Array(N).fill(-1);
  const teinte = masques.map(({ masque }, k) => { const c = [0, 0, 0]; let n = 0; for (let i = 0; i < N; i++) if (masque[i]) { qui[i] = k; if (i % 3 === 0) { n++; for (let j = 0; j < 3; j++) c[j] += lab[i * 3 + j]; } } return c.map((v) => v / (n || 1)); });
  const m = new Float32Array(N); for (let i = 0; i < N; i++) m[i] = qui[i] >= 0 ? 1 : 0;
  const flou = flouBoite3(m, W, H, 3), ecart = (i, c) => Math.hypot(0.5 * (lab[i * 3] - c[0]), lab[i * 3 + 1] - c[1], lab[i * 3 + 2] - c[2]);
  let front = []; for (let i = 0; i < N; i++) if (qui[i] >= 0) front.push(i);
  for (let p = 0; p < pas; p++) {
    const s = [];
    for (const i of front) { const x = i % W; for (const j of [x > 3 ? i - 1 : -1, x < W - 4 ? i + 1 : -1, i - W, i + W]) {
      if (j < 4 * W || j >= N - 4 * W || qui[j] >= 0) continue;
      const c = teinte[qui[i]];
      if (!ciel[j]) {
        const gx = flou[j - 1] - flou[j + 1], gy = flou[j - W] - flou[j + W], l = Math.hypot(gx, gy); if (l < 1e-3) continue;
        const X = Math.min(W - 1, Math.max(0, Math.round((j % W) + gx / l * (pas + 3)))), Y = Math.min(H - 1, Math.max(0, Math.round(((j / W) | 0) + gy / l * (pas + 3)))), o = Y * W + X;
        if (qui[o] >= 0 || ecart(j, c) > 0.8 * ecart(j, [lab[o * 3], lab[o * 3 + 1], lab[o * 3 + 2]])) continue;
      } else if (p > 0) continue; // un pixel de mélange entre la tuile et le ciel
      qui[j] = qui[i]; s.push(j);
    } }
    for (const j of s) { masques[qui[j]].masque[j] = 1; masques[qui[j]].aire++; }
    front = s;
  }
}
function flouBoite3(v, W, H, r) {
  const t = new Float32Array(v.length), o = new Float32Array(v.length);
  for (let y = 0; y < H; y++) { let s = 0; for (let x = -r; x < W; x++) { if (x + r < W) s += v[y * W + x + r]; if (x - r - 1 >= 0) s -= v[y * W + x - r - 1]; if (x >= 0) t[y * W + x] = s; } }
  for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y < H; y++) { if (y + r < H) s += t[(y + r) * W + x]; if (y - r - 1 >= 0) s -= t[(y - r - 1) * W + x]; if (y >= 0) o[y * W + x] = s / (2 * r + 1) ** 2; } }
  return o;
}

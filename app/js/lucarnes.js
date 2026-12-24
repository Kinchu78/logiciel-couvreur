// Petits toits de lucarnes sur un versant. Leur forme est calculée dans l'espace : façade d'aplomb posée sur le versant,
// égout de la lucarne lu sur la photo, puis croupe (deux arêtiers) ou toit simple (chien-assis). Parmi les formes possibles,
// on garde celle dont les bords se voient le mieux dans les tuiles en place ; si rien ne se voit, rien n'est dessiné.
const scal = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], croix = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const plus = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]], norme = (a) => Math.hypot(a[0], a[1], a[2]);
const unite = (a) => { const l = norme(a) || 1; return a.map((v) => v / l); };

// → pour chaque versant : [{ faces: [{ coins, L, R, bord }], aretes: [{ type, p, q, dp, dq, long }] }]
//   coins : rectangle posé dans le plan du petit pan (faîtage gauche, faîtage droite, égout droite, égout gauche), L × R ses
//   côtés dans l'unité du versant ; bord : contour du pan sur la photo
export function petitsToits({ lab, toit, ciel, W, H, masques, reperes }) {
  const T = Math.max(W, H);
  let vue = null;
  return masques.map(({ masque }, k) => {
    const q = reperes[k], res = []; if (!q.coins) return res;
    for (const e of egouts({ W, H, toit, q })) {
      const l = e.b[0] - e.a[0], x = Math.round((e.g[0] + e.d[0]) / 2), y = Math.round((e.g[1] + e.d[1]) / 2 - T * 0.006);
      // parallèle aux rangs, au-dessus de l'égout du versant, et pas la largeur du toit
      if (!masque[y * W + x] || Math.abs(e.b[1] - e.a[1]) > 0.1 * l || e.a[1] > q.y0 + 0.85 * (q.y1 - q.y0) || l > 0.8 * (q.x1 - q.x0) || e.d[0] - e.g[0] < 0.05 * T) continue;
      vue ||= preparer({ lab, toit, ciel, W, H });
      const r = chercher(vue, q, e); if (r) res.push(r);
    }
    for (const f of frontons({ W, H, toit, ciel })) {
      if (![f.g, f.d].some(([x, y], c) => masque[Math.round(y) * W + Math.min(W - 1, Math.max(0, Math.round(x + (c ? 1 : -1) * 0.012 * T)))])) continue;
      vue ||= preparer({ lab, toit, ciel, W, H });
      const r = fronton(vue, q, f); if (r) res.push(r);
    }
    return res;
  });
}

// Bords bas du toit : suites de points presque droites, avec des tuiles juste au-dessus et rien juste en dessous
function egouts({ W, H, toit, q }) {
  const T = Math.max(W, H), m = Math.max(3, Math.round(T * 0.006)), chaines = [], res = [];
  let ouvertes = [];
  for (let x = 0; x < W; x++) {
    const suite = [];
    for (let y = m, plein = 0; y < H - m; y++) {
      if (toit[y * W + x]) { plein++; continue; }
      let vide = plein >= 2 * m ? 0 : m; plein = 0; if (vide) continue;
      while (vide < m && !toit[(y + vide) * W + x]) vide++;
      if (vide < m) continue;
      let c = null, dc = Math.max(3, 0.6 * m);
      for (const o of ouvertes) { const d = Math.abs(o[o.length - 1][1] - y); if (d <= dc && !suite.includes(o)) { c = o; dc = d; } }
      if (!c) chaines.push(c = []);
      c.push([x, y]); suite.push(c);
    }
    ouvertes = suite.concat(ouvertes.filter((o) => !suite.includes(o) && x - o[o.length - 1][0] < m));
  }
  for (const c of chaines) {
    if (c.length < 0.018 * T) continue;
    // droite portée par le plus de points
    let best = []; const tol = Math.max(1.5, T * 0.0016), pas = Math.max(1, c.length >> 5);
    for (let i = 0; i < c.length; i += pas) for (let j = i + (c.length >> 2); j < c.length; j += pas) {
      const [xa, ya] = c[i], p = (c[j][1] - ya) / (c[j][0] - xa); if (!(Math.abs(p) < 0.8)) continue;
      const bons = c.filter(([x, y]) => Math.abs(y - ya - p * (x - xa)) < tol); if (bons.length > best.length) best = bons;
    }
    const n = best.length; if (n < 0.5 * c.length || n < 0.015 * T) continue;
    let sx = 0, sy = 0, sxx = 0, sxy = 0; for (const [x, y] of best) { sx += x; sy += y; sxx += x * x; sxy += x * y; }
    const p = (n * sxy - sx * sy) / (n * sxx - sx * sx), o = (sy - p * sx) / n, g = [best[0][0], p * best[0][0] + o], d = [best[n - 1][0], p * best[n - 1][0] + o];
    res.push([g, d]);
  }
  // deux morceaux du même bord (coupé par un reflet, un trait d'ombre) n'en font qu'un
  res.sort((a, b) => a[0][0] - b[0][0]);
  for (let k = 0; k < res.length; k++) for (let j = k + 1; j < res.length; j++) {
    const [g, xa] = res[k], [xb, d] = res[j], ecart = ([x, y]) => Math.abs(g[1] + (d[1] - g[1]) * (x - g[0]) / (d[0] - g[0]) - y);
    if (xb[0] > xa[0] && xb[0] - xa[0] < 0.02 * T && ecart(xa) < 0.5 * m && ecart(xb) < 0.5 * m) { res[k] = [g, d]; res.splice(j, 1); j = k; }
  }
  return res.map(([g, d]) => ({ g, d, a: q.sur(...g), b: q.sur(...d) })).filter((e) => e.a && e.b);
}

// Pointes de pignon : le haut d'un trou du toit fait un angle, deux bords droits qui descendent de chaque côté, avec des
// tuiles (ou le ciel) au-dessus → [{ s, g, d }] : sommet, bas du bord gauche, bas du bord droit
function frontons({ W, H, toit, ciel }) {
  const T = Math.max(W, H), m = Math.max(3, Math.round(T * 0.006)), min = Math.max(6, 0.016 * T), res = [], haut = [];
  // bord haut de chaque trou, colonne par colonne
  for (let x = 0; x < W; x++) { const l = []; for (let y = m; y < H - m; y++) { const i = y * W + x; if ((toit[i - W] || ciel[i - W]) && !toit[i] && !ciel[i]) { let v = 0; while (v < m && !toit[i + v * W] && !ciel[i + v * W]) v++; if (v === m) l.push(y); } } haut.push(l); }
  const suivre = (x, y, sens) => { // descend le long du bord, de colonne en colonne
    const pts = [[x, y]]; let trou = 0;
    for (let u = x + sens; u >= 0 && u < W && trou < m; u += sens) { const p = pts[pts.length - 1]; let b = null; for (const v of haut[u]) { const e = v - p[1]; if (e > -2 && e < 3 * (trou + 1) + 1 && (b === null || e < b - p[1])) b = v; } if (b === null) trou++; else { trou = 0; pts.push([u, b]); } }
    return pts;
  };
  const bord = (pts) => { // plus longue partie droite depuis le sommet
    let best = null;
    for (let n = Math.round(min * 0.6); n < pts.length; n = Math.max(n + 1, Math.round(n * 1.12))) {
      const c = pts.slice(Math.round(n * 0.08), n + 1), k = c.length; let sx = 0, sy = 0, sxx = 0, sxy = 0; for (const [x, y] of c) { sx += x; sy += y; sxx += x * x; sxy += x * y; }
      const p = (k * sxy - sx * sy) / (k * sxx - sx * sx), o = (sy - p * sx) / k; let e = 0; for (const [x, y] of c) e += Math.min(16, (y - p * x - o) ** 2); e = Math.sqrt(e / k);
      if (e < Math.max(1, T * 0.0011) * (1 + n / (0.2 * T))) best = { p, o, x: c[k - 1][0], n: k };
    }
    return best;
  };
  for (let x = m; x < W - m; x++) for (const y of haut[x]) {
    // sommet local
    let bas = false; for (let u = x - m; u <= x + m && !bas; u++) for (const v of haut[u]) if (v < y && y - v < 2 * m || (v === y && u < x)) { bas = true; break; } if (bas) continue;
    const G = bord(suivre(x, y, -1)), D = bord(suivre(x, y, 1)); if (!G || !D || !(G.p < -0.3) || !(D.p > 0.3) || G.p < -4 || D.p > 4) continue;
    const xs = (D.o - G.o) / (G.p - D.p), s = [xs, G.p * xs + G.o]; if (Math.abs(xs - x) > 1.5 * m || xs - G.x < min * 0.6 || D.x - xs < min * 0.6 || Math.abs(s[1] - y) > 1.5 * m) continue;
    res.push({ s, g: [G.x, G.p * G.x + G.o], d: [D.x, D.p * D.x + D.o] });
  }
  return res;
}

// Lucarne à fronton : deux petits versants et un faîtage qui part du sommet du pignon vers l'arrière. De face, on ne voit que
// le pignon ; de côté, on voit un des deux versants. Dans l'espace, le pignon doit être symétrique : c'est ce qui écarte
// les fausses pointes.
function fronton(vue, q0, { s, g, d }) {
  const { W, H, toit } = vue; let mieux = null;
  // tuiles de chaque côté du pignon
  const pres = (x, y) => { x = Math.round(x); y = Math.round(y); return x < 1 || y < 1 || x >= W - 1 || y >= H - 1 ? 0 : toit[y * W + x]; }, l = d[0] - g[0];
  let a = 0, b = 0; for (const z of [0, 0.15, 0.3, 0.45]) { let u = 0, v = 0; for (let t = 0.04; t < 0.7; t += 0.03) { u ||= pres(g[0] - t * l, g[1] + z * l); v ||= pres(d[0] + t * l, d[1] + z * l); } a += u; b += v; } if (Math.min(a, b) < 2 || a + b < 6) return null;
  // l'intérieur du pignon n'est pas du toit, même s'il en reste des miettes
  const vide = Uint8Array.from(toit); remplir([s, d, [d[0], d[1] + 0.25 * l], [g[0], g[1] + 0.25 * l], g], W, H, (i) => { vide[i] = 0; });
  for (const deg of [20, 25, 30, 35, 40, 45, 50]) {
    const q = penche(q0, deg), o = assise({ W, H, toit: vide, q, egout: { g, d } }); if (!o) continue;
    const S = o.facade(s), G = o.facade(g), D = o.facade(d); if (!S || !G || !D) continue;
    const ag = scal(plus(S, G, -1), o.r), ad = scal(plus(D, S, -1), o.r), hg = scal(plus(S, G, -1), o.haut), hd = scal(plus(S, D, -1), o.haut); if (!(ag > 0) || !(ad > 0) || !(hg > 0) || !(hd > 0) || ag + ad > 0.4 * (q.x1 - q.x0) || Math.max(hg, hd) > 0.5 * (q.y1 - q.y0)) continue;
    const pg = Math.atan2(hg, ag) * 180 / Math.PI, pd = Math.atan2(hd, ad) * 180 / Math.PI, p = (pg + pd) / 2; if (p < 24 || p > 64 || Math.abs(pg - pd) > 16) continue;
    const c = formeFronton(o, S, Math.max(ag, ad), Math.tan(p * Math.PI / 180)); if (!c) continue;
    const w = Math.max(0, ...c.cotes.map((k) => 0.5 * nettete(vue, k.noue) + 0.5 * nettete(vue, k.faitage))) - 0.02 * Math.abs(pg - pd) - 0.02 * ((deg - PENTE) / 5) ** 2;
    if (!mieux || w > mieux.w) mieux = { w, c };
  }
  return mieux && mieux.w > 0.4 ? mieux.c.finir() : null;
}

function remplir(poly, W, H, f) {
  const ys = poly.map((c) => c[1]);
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(H - 1, Math.ceil(Math.max(...ys))); y++) {
    const xs = []; for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) if ((poly[a][1] > y) !== (poly[b][1] > y)) xs.push(poly[a][0] + (poly[b][0] - poly[a][0]) * (y - poly[a][1]) / (poly[b][1] - poly[a][1]));
    xs.sort((a, b) => a - b); for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.ceil(xs[k])); x <= Math.min(W - 1, xs[k + 1]); x++) f(y * W + x);
  }
}

// Pignon de sommet S, de demi-largeur d et de pente p ; le faîtage recule à l'horizontale jusqu'au versant (ou à son faîtage)
function formeFronton(o, S, d, p) {
  const { e, r, haut, photo, n, q, faitage } = o, dos = e.map((v) => -v), recul = (P) => scal(n, P) / scal(n, e), t = Math.min(recul(S), faitage(S, dos)); if (!(t > 0)) return null;
  const R = plus(S, dos, t), cotes = [];
  for (const v of [-1, 1]) {
    const P = plus(plus(S, r, v * d), haut, -p * d), u = recul(P); if (!(u > 0)) continue; const F = plus(P, dos, u);
    const monte = plus(plus(S, P, -1), e, -scal(plus(S, P, -1), e)), pan = v > 0 ? petitPan(o, P, F, monte, [S, R, F, P]) : petitPan(o, F, P, monte, [R, S, P, F]); if (!pan) continue;
    let aire = 0; pan.bord.forEach(([x, y], i) => { const [x2, y2] = pan.bord[(i + 1) % 4]; aire += (x * y2 - x2 * y) / 2; }); if (Math.abs(aire) < 60) continue;
    cotes.push({ pan, noue: { p: photo(R), q: photo(F) }, faitage: { p: photo(S), q: photo(R) }, F });
  }
  if (!cotes.length) return null;
  return { cotes, finir: () => ({ faces: cotes.map((c) => c.pan), aretes: [...cotes.map((c) => arete(o, 'noue', R, c.F)), arete(o, 'faitage', S, R)], joues: [], fronton: true }) };
}

// Couleurs lissées 3 × 3, et écart ordinaire entre deux points voisins du toit (dessin des tuiles, mousse)
function preparer({ lab, toit, ciel, W, H }) {
  const N = W * H, A = new Float32Array(N * 3), e = Math.max(2.5, Math.max(W, H) * 0.0028), pas = Math.round(2 * e);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    for (let c = 0; c < 3; c++) { let s = 0; for (let b = -W; b <= W; b += W) for (let a = -1; a <= 1; a++) s += lab[(i + a + b) * 3 + c]; A[i * 3 + c] = s / 9; }
  }
  let s2 = 0, n = 0;
  for (let i = 0; i < N - W * pas - pas; i += 17) if (toit[i]) for (const v of [pas, W * pas]) if (toit[i + v]) { for (let c = 0; c < 3; c++) s2 += (A[i * 3 + c] - A[(i + v) * 3 + c]) ** 2; n++; }
  return { A, toit, ciel, W, H, e, bruit: Math.sqrt(s2 / (n || 1)) || 1 };
}

// Netteté d'une ligne : différence de teinte entre ses deux côtés, ou ligne plus claire ou plus sombre que ses deux côtés.
// Seulement là où il y a des tuiles des deux côtés (ou le ciel d'un côté) : le bord de la façade ne compte pas.
function nettete({ A, W, H, e, toit, ciel, bruit }, { p, q }) {
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 4 * e) return 0;
  const ux = (q[0] - p[0]) / l, uy = (q[1] - p[1]) / l, D = [0, 0, 0]; let c = 0, n = 0, tot = 0;
  for (let t = 0.06 * l; t < 0.94 * l; t++) {
    const x = p[0] + ux * t, y = p[1] + uy * t, xa = Math.round(x - uy * e), ya = Math.round(y + ux * e), xb = Math.round(x + uy * e), yb = Math.round(y - ux * e);
    if (Math.min(xa, xb, ya, yb) < 1 || Math.max(xa, xb) >= W - 1 || Math.max(ya, yb) >= H - 1) continue;
    const a = ya * W + xa, b = yb * W + xb, m = Math.round(y) * W + Math.round(x); tot++;
    if (!(toit[a] ? toit[b] || ciel[b] : ciel[a] && toit[b])) continue;
    n++; for (let k = 0; k < 3; k++) D[k] += A[a * 3 + k] - A[b * 3 + k];
    c += A[m * 3] - 0.5 * (A[a * 3] + A[b * 3]);
  }
  return n > 0.75 * tot && n > 0.6 * l ? Math.max(norme(D), 1.3 * Math.abs(c)) / n / bruit : 0;
}

const franc = (vue, c) => { const a = nettete(vue, c.lignes[0]), b = nettete(vue, c.lignes[1]); return Math.min(a, b) + 0.5 * Math.max(a, b); };
// Différence de teinte entre le dessus (des tuiles) et le dessous d'une ligne
function contraste({ A, W, H, e, toit, bruit }, { p, q }) {
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 4 * e) return 0;
  const ux = (q[0] - p[0]) / l, uy = (q[1] - p[1]) / l, v = ux > 0 ? 1 : -1, D = [0, 0, 0]; let n = 0;
  for (let t = 0.1 * l; t < 0.9 * l; t++) {
    const x = p[0] + ux * t, y = p[1] + uy * t, xa = Math.round(x + v * uy * e), ya = Math.round(y - v * ux * e), xb = Math.round(x - v * uy * e), yb = Math.round(y + v * ux * e);
    if (Math.min(xa, xb, ya, yb) < 1 || Math.max(xa, xb) >= W - 1 || Math.max(ya, yb) >= H - 1 || !toit[ya * W + xa]) continue;
    n++; for (let k = 0; k < 3; k++) D[k] += A[(ya * W + xa) * 3 + k] - A[(yb * W + xb) * 3 + k];
  }
  return n > 0.6 * l && D[0] > 0 ? Math.min(2.5, norme(D) / n / bruit) : 0;
}

// La verticale de la photo est mal connue (la pente du versant aussi) : le petit toit se dessine avec une pente plausible
const penche = (q, deg) => { const a = deg * Math.PI / 180; return { ...q, haut: unite(plus(q.n.map((v) => -v * Math.cos(a)), q.s, -Math.sin(a))) }; };
const PENTE = 43;

function chercher(vue, q0, egout) {
  const { A, W, H, e, toit } = vue, { g, d } = egout, v = [d[0] - g[0], d[1] - g[1]], pas = [0, 0.05, 0.1, 0.16, 0.23, 0.3];
  // écart de teinte entre le dessus et le dessous de l'égout, sur une partie de sa longueur
  const ecart = (a, b) => {
    const s = [0, 0, 0]; let n = 0;
    for (let t = a; t <= b + 1e-6; t += 1 / v[0]) { const x = Math.round(g[0] + t * v[0]), y = g[1] + t * v[1], i = Math.round(y - e) * W + x, j = Math.round(y + e) * W + x; if (x > 0 && x < W) for (let c = 0; c < 3; c++) s[c] += A[i * 3 + c] - A[j * 3 + c]; n++; }
    return s.map((x) => x / n);
  };
  // sous l'égout d'une lucarne, il y a de l'ombre ; une fenêtre de toit ou un panneau n'en a pas
  const milieu = ecart(0.1, 0.9), n2 = scal(milieu, milieu); if (milieu[0] < 5) return null;
  const suite = (a, b) => (b - a < 0.01 ? 1 : Math.max(0, Math.min(1, 2 * scal(ecart(a, b), milieu) / n2)));
  let croupe = null, simple = null;
  const malus = (h, r) => 0.3 * ((h - 1.3) / 0.4) ** 2 + 0.3 * ((r - 1) / 0.3) ** 2;
  for (const deg of [33, 38, 43, 48]) for (const gg of pas) for (const dd of pas) {
    const G = [g[0] - gg * v[0], g[1] - gg * v[1]], D = [d[0] + dd * v[0], d[1] + dd * v[1]], o = assise({ W, H, toit, q: penche(q0, deg), egout: { g: G, d: D } }); if (!o) continue;
    const hauteur = (s) => (G[1] + D[1]) / 2 - s.p[1] > 0.25 * (D[0] - G[0]);
    const base = -6 * (gg * (1 - suite(-gg, 0)) + dd * (1 - suite(1, 1 + dd))) - 1.5 * Math.abs(gg - dd) - 0.1 * ((deg - PENTE) / 5) ** 2;
    const juger = (c, moins) => franc(vue, c) + base - moins;
    for (let h = 0.5; h <= 2.01; h += 0.125) for (const r of [0.6, 0.8, 1, 1.2, 1.4]) {
      const c = formeCroupe(o, h, r); if (!c || !hauteur(c.lignes[0])) continue;
      const w = juger(c, malus(h, r)); if (!croupe || w > croupe.w) croupe = { w, c, o, G, D };
    }
    for (const k of [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9]) for (const r of [0, 0.1, 0.2, 0.3, 0.4]) {
      const c = formeSimple(o, k, r); if (!c || !hauteur(c.lignes[0])) continue;
      const w = juger(c, r); if (!simple || w > simple.w) simple = { w, c, o, G, D };
    }
  }
  // des tuiles de chaque côté de la lucarne, et une façade à la bonne largeur : plus étroite que l'égout d'une croupe
  const lire = (m, t, z) => { const larg = m.D[0] - m.G[0], x = Math.round(m.G[0] + t * larg), y = Math.round(m.G[1] + t * (m.D[1] - m.G[1]) + z * larg); return x < 2 || x > W - 3 || y > H - 3 ? 1 : toit[y * W + x]; };
  const plausible = (m, seuil, max) => {
    if (!m || m.w < seuil) return false;
    for (const cote of [[-0.12, -0.2, -0.28], [1.12, 1.2, 1.28]]) { let n = 0; for (const t of cote) for (const z of [0.1, 0.2, 0.3, 0.4]) n += lire(m, t, z); if (n < 8) return false; }
    let trou = 0; for (let t = -0.4; t <= 1.4; t += 0.01) if (!lire(m, t, 0.3)) trou += 0.01;
    return trou >= 0.4 && trou <= max;
  };
  // un toit simple se confond avec un mur qui avance : il faut voir les tuiles reprendre sous la fenêtre
  const tuilesDessous = (m) => { let n = 0; for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) for (let z = 0.25; z < 1; z += 0.02) if (lire(m, t, z) && lire(m, t, z + 0.02)) { n++; break; } return n >= 2; };
  const encroupe = croupe && (!simple || croupe.w + 0.4 > simple.w) && plausible(croupe, 0.4, 0.95), m = encroupe ? croupe : simple;
  if (!encroupe && !(plausible(simple, 0.7, 1.3) && tuilesDessous(simple))) return null;
  // pente du versant : celle qui place le mieux l'égout de côté de la croupe, quand on le voit ; le sommet reste où il est
  if (encroupe) {
    const s0 = m.c.lignes[0].p, jeu = 0.07 * (m.D[0] - m.G[0]); let mieux = null;
    for (const deg of [35, 39, 43, 47, 51]) {
      const o = assise({ W, H, toit, q: penche(q0, deg), egout: { g: m.G, d: m.D } }); if (!o) continue;
      for (let h = 0.5; h <= 2.01; h += 0.125) for (const r of [0.6, 0.8, 1, 1.2, 1.4]) {
        const c = formeCroupe(o, h, r), s = c && c.lignes[0].p; if (!c || Math.hypot(s[0] - s0[0], s[1] - s0[1]) > jeu) continue;
        const w = franc(vue, c) - malus(h, r) - 0.25 * ((deg - PENTE) / 6) ** 2 + 0.5 * Math.max(0, ...c.cotes.map((l) => contraste(vue, l)));
        if (!mieux || w > mieux.w) mieux = { w, c, o };
      }
    }
    if (mieux) { m.c = mieux.c; m.o = mieux.o; }
  }
  // façade : bords gauche et droit du trou, un peu sous l'égout
  const bords = [0, 1].map((cote) => { const v = []; for (const z of [0.12, 0.2, 0.28, 0.36]) for (let t = 0.5; t > -0.4 && t < 1.4; t += cote ? 0.004 : -0.004) if (lire(m, t, z)) { v.push([t, z]); break; } v.sort((a, b) => a[0] - b[0]); const [t, z] = v[v.length >> 1] || [cote, 0.2], larg = m.D[0] - m.G[0]; return [m.G[0] + t * larg, m.G[1] + t * (m.D[1] - m.G[1]) + z * larg]; });
  const r = m.c.finir(); return r && { ...r, joues: encroupe ? joues(vue, m.o, bords) : [] };
}

// Repère de la lucarne : e vers l'extérieur (horizontal), haut, r le long de l'égout ; origine au centre du versant
function assise({ W, H, toit, q, egout: { g, d } }) {
  const sh = scal(q.s, q.haut), e = unite(plus(q.s, q.haut, -sh)), cx = W / 2, cy = H / 2, pieds = [];
  // pied de la façade : là où les tuiles reprennent sous la lucarne, sinon l'égout du versant
  for (const t of [0.3, 0.4, 0.5, 0.6, 0.7]) {
    const x = Math.round(g[0] + t * (d[0] - g[0])); let y = Math.round(g[1] + t * (d[1] - g[1])) + 3;
    while (y < H - 3 && !(toit[y * W + x] && toit[(y + 3) * W + x])) y++;
    const p = y < H - 3 ? q.sur(x, y) : null; pieds.push(p && p[1] < q.y1 ? p[1] : q.y1);
  }
  pieds.sort((a, b) => a - b);
  const f3 = plus(q.P0, q.s, pieds[2]);
  const surFacade = ([x, y], debord) => { const u = [(x - cx) / q.f, (y - cy) / q.f, 1], z = (scal(f3, e) + debord) / scal(u, e); return z > 0 ? plus(u.map((v) => v * z), q.P0, -1) : null; };
  const photo = (P) => { const z = q.P0[2] + P[2]; return z > 0 ? [cx + q.f * (q.P0[0] + P[0]) / z, cy + q.f * (q.P0[1] + P[1]) / z] : null; };
  let A = surFacade(g, 0), B = surFacade(d, 0); if (!A || !B) return null;
  const debord = 0.08 * scal(plus(B, A, -1), q.r); A = surFacade(g, debord); B = surFacade(d, debord); if (!A || !B) return null;
  const mi = plus(A, B).map((v) => v / 2), w = scal(plus(B, A, -1), q.r); if (!(w > 0)) return null;
  // distance à parcourir depuis P dans la direction v pour arriver, sur la photo, à la ligne de faîtage du versant
  const h0 = q.versPhoto(q.x0, q.y0), h1 = q.versPhoto(q.x1, q.y0);
  const faitage = (P, v) => {
    if (!h0 || !h1) return Infinity;
    const sous = (t) => { const c = photo(plus(P, v, t)); return !c || c[1] > h0[1] + (h1[1] - h0[1]) * (c[0] - h0[0]) / (h1[0] - h0[0]); };
    let a = 0, b = 6 * w; if (sous(b)) return Infinity; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (sous(m)) a = m; else b = m; } return a;
  };
  return { q, e, mi, w, photo, facade: (p) => surFacade(p, 0), faitage, haut: q.haut, r: q.r, n: q.n, pente: Math.asin(Math.min(1, -sh)) };
}

// Petit pan : ses quatre coins de rectangle (égout de G à D, « monte » jusqu'au faîtage) et son contour ; null s'il tourne le dos
function petitPan({ q, photo }, G, D, monte, contour) {
  const a = plus(D, G, -1), n = croix(a, monte.map((v) => -v)), L = norme(a), R = norme(monte);
  if (scal(n, plus(q.P0, G)) <= 0 || !(L > 0) || !(R > 0)) return null;
  const coins = [plus(G, monte), plus(D, monte), D, G].map(photo), bord = contour.map(photo);
  return coins.every((c) => c) && bord.every((c) => c) ? { coins, L, R, bord } : null;
}
function arete({ q, photo }, type, P, Q) {
  return { type, p: photo(P), q: photo(Q), dp: q.f / (q.P0[2] + P[2]), dq: q.f / (q.P0[2] + Q[2]), long: norme(plus(Q, P, -1)) };
}

// Part d'un triangle qui compte comme du toit
function partToit({ toit, W, H }, [a, b, c]) {
  const cote = (p, q, x, y) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]); let n = 0, t = 0;
  for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))); y < Math.min(H, Math.max(a[1], b[1], c[1])); y++) for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))); x < Math.min(W, Math.max(a[0], b[0], c[0])); x++) {
    const u = cote(a, b, x, y), v = cote(b, c, x, y), w = cote(c, a, x, y); if ((u < 0 || v < 0 || w < 0) && (u > 0 || v > 0 || w > 0)) continue;
    n++; t += toit[y * W + x];
  }
  return n ? t / n : 0;
}

// Joues de la lucarne vues de côté (triangle entre la façade, le versant et l'égout) : ce ne sont pas des tuiles du versant.
// Une joue claire est déjà mise de côté par sa couleur, plus juste que ce triangle ; il sert aux joues couleur de tuiles.
function joues(vue, o, bords) {
  const { q, e, mi, w, r, haut, n, photo, facade } = o, res = [];
  bords.forEach((b, cote) => {
    const P = facade(b); if (!P) return;
    const x = scal(plus(P, mi, -1), r); if (Math.abs(x) > 0.55 * w || (cote ? x : -x) < 0.2 * w) return;
    const dehors = r.map((v) => (cote ? v : -v)); if (scal(dehors, plus(q.P0, P)) >= 0) return;
    // haut du mur (à la hauteur de l'égout), pied sur le versant, et fond : là où le haut du mur rejoint le versant
    const H0 = plus(P, haut, scal(plus(mi, P, -1), haut)), pied = plus(H0, haut, -scal(n, H0) / scal(n, haut)), fond = plus(H0, e, -scal(n, H0) / scal(n, e));
    const t = [H0, pied, fond].map(photo); if (t.every((p) => p) && partToit(vue, t) > 0.75) res.push(t);
  });
  return res;
}

// Croupe : sommet à la hauteur h et en retrait b de l'égout (en part de la demi-largeur)
function formeCroupe(o, h, b) {
  const { e, mi, w, r, haut, photo, n } = o, d = w / 2, pt = (x, y, z) => plus(plus(plus(mi, r, x * d), e, -y * d), haut, z * d);
  const G = pt(-1, 0, 0), D = pt(1, 0, 0), S = pt(0, b, h), recul = (P) => scal(n, P) / scal(n, e), t = recul(S), tg = recul(G), td = recul(D);
  if (!(t > 0) || !(tg > 0) || !(td > 0)) return null;
  const s = photo(S), g = photo(G), f = photo(D); if (!s || !g || !f) return null;
  const Gf = plus(G, e, -tg), Df = plus(D, e, -td);
  // égouts de côté qui dépassent de la façade
  const cotes = [[D, Df, 1], [G, Gf, -1]].map(([P, Q, v]) => ({ p: photo(P), q: photo(Q), v })).filter((l) => l.q && (l.q[0] - l.p[0]) * l.v > 0);
  return { lignes: [{ p: s, q: g }, { p: s, q: f }], cotes, finir: () => {
    const R = plus(S, e, -t), m = (P) => { const u = plus(S, P, -1); return plus(u, e, -scal(u, e)); };
    const droite = petitPan(o, D, Df, m(D), [S, R, Df, D]), gauche = petitPan(o, Gf, G, m(G), [R, S, G, Gf]), avant = petitPan(o, G, D, plus(S, mi, -1), [S, D, G]);
    if (!avant) return null;
    const aretes = [arete(o, 'aretier', S, G), arete(o, 'aretier', S, D)];
    if (droite) aretes.push(arete(o, 'noue', R, Df)); if (gauche) aretes.push(arete(o, 'noue', R, Gf));
    if (droite || gauche) aretes.push(arete(o, 'faitage', S, R));
    return { faces: [droite, gauche, avant].filter((x) => x), aretes };
  } };
}

// Toit simple (chien-assis) : un seul pan, pente k en part de celle du versant, qui se resserre de c vers le haut (en part de
// la demi-largeur) ; il s'arrête sur le versant, au plus tard à son faîtage
function formeSimple(o, k, c) {
  const { e, mi, w, r, haut, photo, n, pente, faitage } = o, d = w / 2, a = pente * k, v = plus(e.map((x) => -x * Math.cos(a)), haut, Math.sin(a));
  const libre = -scal(n, mi) / scal(n, v); if (!(libre > 0)) return null;
  const fin = faitage(mi, v), t = Math.min(libre, fin); if (!(t > 0)) return null;
  const G = plus(mi, r, -d), D = plus(mi, r, d), m = plus(mi, v, t), Gh = plus(m, r, -d * (1 - c)), Dh = plus(m, r, d * (1 - c)), q = [Gh, G, Dh, D].map(photo);
  if (q.some((x) => !x)) return null;
  return { lignes: [{ p: q[0], q: q[1] }, { p: q[2], q: q[3] }], finir: () => {
    const f = petitPan(o, G, D, v.map((x) => x * t), [Gh, Dh, D, G]); if (!f) return null;
    const aretes = [arete(o, 'noue', Gh, G), arete(o, 'noue', Dh, D)]; if (libre <= fin) aretes.push(arete(o, 'noue', Gh, Dh));
    return { faces: [f], aretes };
  } };
}

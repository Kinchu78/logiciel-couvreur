// Ombres des objets posés sur le toit : une lucarne, une cheminée ou une fenêtre de toit cache un peu de ciel autour d'elle
// (ombre de contact) et projette son ombre sur les tuiles, du côté opposé au soleil. Sans elles, l'objet a l'air collé.
// Tout se calcule à plat, dans le plan du versant, sur une grille de quelques centimètres.

const flouter = (v, w, h, r) => { // moyenne glissante sur chaque axe
  const t = new Float32Array(v.length), o = new Float32Array(v.length), m = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) { let s = 0; const l = y * w; for (let x = -r; x <= r; x++) s += v[l + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { t[l + x] = s * m; s += v[l + Math.min(w - 1, x + r + 1)] - v[l + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { o[y * w + x] = s * m; s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
  return o;
};

// Grille du versant : 1 = ses tuiles, 2 = petit toit d'une lucarne, 3 = fenêtre de toit ou panneau, 0 = autre chose ; et les
// objets posés dessus
// Hm : mètres → photo (0 en haut à gauche du versant) ; large × ramp : ses côtés en mètres ; etat(i) : 0, 1, 2 ou 3 au pixel i
export function objetsDuVersant(Hm, large, ramp, etat, W, H) {
  const e = Math.max(0.05, Math.max(large, ramp) / 420), w = Math.ceil(large / e), h = Math.ceil(ramp / e), G = new Uint8Array(w * h), objet = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x + 0.5) * e, v = (y + 0.5) * e, z = Hm[6] * u + Hm[7] * v + Hm[8], px = Math.floor((Hm[0] * u + Hm[1] * v + Hm[2]) / z), py = Math.floor((Hm[3] * u + Hm[4] * v + Hm[5]) / z);
    if (px >= 0 && py >= 0 && px < W && py < H) G[y * w + x] = etat(py * W + px);
  }
  // un trou entre deux morceaux de tuiles du même rang : un objet posé sur le toit
  const min = Math.round(0.15 / e), max = Math.round(4.5 / e);
  for (let y = 0; y < h; y++) for (let x = 0, d = -1; x < w; x++) if (G[y * w + x] === 1) { const n = x - d - 1; if (d >= 0 && n >= min && n <= max) for (let k = d + 1; k < x; k++) objet[y * w + k] = 1; d = x; }
  // hauteur au-dessus des tuiles : une lucarne sort du toit de plus en plus en descendant, une fenêtre de toit à peine
  const vu = new Uint8Array(w * h), haut = new Float32Array(w * h), zones = [];
  for (let s = 0; s < w * h; s++) {
    if (!objet[s] || vu[s]) continue; const pile = [s], z = []; vu[s] = 1; let petit = 0, plat = 0;
    while (pile.length) { const i = pile.pop(), x = i % w; z.push(i); if (G[i] === 2) petit++; else if (G[i] === 3) plat++; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && objet[j] && !vu[j]) { vu[j] = 1; pile.push(j); } }
    const aire = z.length * e * e; if (aire < 0.06) { for (const i of z) objet[i] = 0; continue; }
    let y0 = h, x0 = w, x1 = 0; for (const i of z) { y0 = Math.min(y0, (i / w) | 0); x0 = Math.min(x0, i % w); x1 = Math.max(x1, i % w); }
    const bas = plat > 0.5 * z.length || (!petit && aire < 1.7); for (const i of z) haut[i] = bas ? 0.12 : Math.min(1, 0.6 * (((i / w) | 0) - y0 + 1) * e);
    zones.push({ x0, x1, y0, z, bas });
  }
  return zones.length ? { e, w, h, G, objet, haut, zones } : null;
}

// Le côté du soleil, lu sur l'ancien toit : les tuiles sont plus sombres d'un côté des lucarnes que de l'autre. 0 si rien de net
export function coteDesOmbres(O, Hm, L, W, H) {
  const { e, w, h, G, zones } = O, n = Math.round(0.7 / e), s = [[], []];
  for (const { x0, x1, z, bas } of zones) {
    if (bas) continue; const lignes = new Set(z.map((i) => (i / w) | 0));
    for (const y of lignes) for (let k = 2; k < n; k++) for (const [j, x] of [[0, x0 - k], [1, x1 + k]]) if (x >= 0 && x < w && G[y * w + x] === 1) {
      const u = (x + 0.5) * e, v = (y + 0.5) * e, q = Hm[6] * u + Hm[7] * v + Hm[8], px = Math.floor((Hm[0] * u + Hm[1] * v + Hm[2]) / q), py = Math.floor((Hm[3] * u + Hm[4] * v + Hm[5]) / q); s[j].push(L[py * W + px]);
    }
  }
  if (s[0].length < 60 || s[1].length < 60) return 0;
  const [g, d] = s.map((l) => l.reduce((a, b) => a + b, 0) / l.length); return g > 1.1 * d ? -1 : d > 1.1 * g ? 1 : 0;
}

// Ombre au sol des tuiles : 1 = en pleine lumière. franc : de vraies ombres portées se voient sur la photo (sinon, plus courtes et plus légères). soleil : dans le repère du versant [rang, vers le faîtage, dehors]
export function ombresDuVersant(O, [su, sy, sz], franc = true) {
  const { e, w, h, objet, haut } = O, S = new Float32Array(w * h), n = w * h, hz = Math.max(0.45, sz) * (franc ? 1 : 1.5), force = franc ? 0.46 : 0.33;
  for (let i = 0; i < n; i++) {
    if (!haut[i]) continue; const x = i % w, y = (i / w) | 0, du = -su / hz * haut[i] / e, dv = sy / hz * haut[i] / e, k = Math.max(1, Math.ceil(Math.max(Math.abs(du), Math.abs(dv))));
    for (let t = 0; t <= k; t++) { const a = Math.round(x + du * t / k), b = Math.round(y + dv * t / k); if (a >= 0 && a < w && b < h) S[b * w + a] = 1; }
  }
  const doux = flouter(flouter(S, w, h, Math.max(1, Math.round(0.05 / e))), w, h, 1), contact = flouter(flouter(Float32Array.from(objet), w, h, Math.round(0.12 / e)), w, h, Math.max(1, Math.round(0.06 / e))), o = new Float32Array(n);
  for (let i = 0; i < n; i++) o[i] = (1 - force * doux[i]) * (1 - 0.5 * Math.min(0.5, contact[i]));
  return o;
}

// Reporte l'ombre sur les pixels du versant (Hinv : photo → mètres)
export function poserOmbres(O, ombre, Hinv, garde, clarte, W, H) {
  const { e, w, h } = O, m = Hinv;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (!garde[i]) continue;
    const z = m[6] * (x + 0.5) + m[7] * (y + 0.5) + m[8], a = Math.min(w - 1.001, Math.max(0, (m[0] * (x + 0.5) + m[1] * (y + 0.5) + m[2]) / z / e - 0.5)), b = Math.min(h - 1.001, Math.max(0, (m[3] * (x + 0.5) + m[4] * (y + 0.5) + m[5]) / z / e - 0.5)), x0 = a | 0, y0 = b | 0, fx = a - x0, fy = b - y0, j = y0 * w + x0;
    clarte[i] *= (ombre[j] * (1 - fx) + ombre[j + 1] * fx) * (1 - fy) + (ombre[j + w] * (1 - fx) + ombre[j + w + 1] * fx) * fy;
  }
}

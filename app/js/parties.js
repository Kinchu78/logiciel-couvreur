import { eroder, analyserVersants, toitParParties, reperesVersants, aretesVersants, reunirVersants } from './versants.js';
import { finirEgout } from './egout.js';
import { prolongerBords } from './rives.js';
import { petitsToits } from './lucarnes.js';

// Parties de la maison : une petite tête apprise, posée sur les mesures du modèle de profondeur, donne pour chaque point de
// la photo la chance que ce soit de la tuile, une cheminée, une fenêtre de toit, un mur, le ciel, un arbre ou une
// gouttière. Ici on en tire le toit à couvrir : ses pixels, ce qu'il faut laisser en place, et la maison principale.
export const RESTE = 0, TOIT = 1, CHEMINEE = 2, POSE = 3, MUR = 4, CIEL = 5, VERT = 6, GOUTTIERE = 7, NB = 8;

// Passes du modèle [{ p (NB × h × w, de 0 à 1), w, h, cadre: [x0, y0, x1, y1] }], de la plus large à la plus serrée
// → une carte par partie, à la taille de la photo (0 à 255). Près du bord d'une passe serrée, on revient à la plus large
export function assembler(passes, W, H) {
  const N = W * H, P = Array.from({ length: NB }, () => new Uint8Array(N));
  passes.forEach(({ p, w, h, cadre: [x0, y0, x1, y1] }, k) => {
    const ex = w / (x1 - x0), ey = h / (y1 - y0), n = w * h, bord = 0.04 * Math.max(x1 - x0, y1 - y0), v = new Float32Array(NB);
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) {
      const b = Math.min(h - 1, Math.max(0, (y + 0.5 - y0) * ey - 0.5)), b0 = Math.floor(b), b1 = Math.min(h - 1, b0 + 1), fb = b - b0;
      const my = Math.min(y0 > 0 ? (y - y0) / bord : 1, y1 < H ? (y1 - 1 - y) / bord : 1, 1);
      for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) {
        const a = Math.min(w - 1, Math.max(0, (x + 0.5 - x0) * ex - 0.5)), a0 = Math.floor(a), a1 = Math.min(w - 1, a0 + 1), fa = a - a0;
        const q = (1 - fa) * (1 - fb), r = fa * (1 - fb), s = (1 - fa) * fb, t = fa * fb, i = y * W + x;
        for (let c = 0; c < NB; c++) { const o = c * n; v[c] = q * p[o + b0 * w + a0] + r * p[o + b0 * w + a1] + s * p[o + b1 * w + a0] + t * p[o + b1 * w + a1]; }
        // la passe serrée compte pour les trois quarts
        const part = k ? 0.75 * Math.max(0, Math.min(my, x0 > 0 ? (x - x0) / bord : 1, x1 < W ? (x1 - 1 - x) / bord : 1)) : 1;
        for (let c = 0; c < NB; c++) P[c][i] = Math.round(part * v[c] * 255 + (1 - part) * P[c][i]);
      }
    }
  });
  return P;
}

// moyenne sur une fenêtre de 2r + 1 pixels
function moyenne(v, W, H, r) {
  const t = new Float32Array(v.length), o = new Float32Array(v.length), c = new Float32Array(W);
  for (let y = 0; y < H; y++) {
    let s = 0, l = y * W; for (let x = 0; x < Math.min(r, W); x++) s += v[l + x];
    for (let x = 0; x < W; x++) { if (x + r < W) s += v[l + x + r]; if (x - r - 1 >= 0) s -= v[l + x - r - 1]; t[l + x] = s / (Math.min(W - 1, x + r) - Math.max(0, x - r) + 1); }
  }
  for (let y = 0; y < Math.min(r, H); y++) for (let x = 0; x < W; x++) c[x] += t[y * W + x];
  for (let y = 0; y < H; y++) {
    const n = Math.min(H - 1, y + r) - Math.max(0, y - r) + 1, a = (y + r) * W, b = (y - r - 1) * W, l = y * W;
    for (let x = 0; x < W; x++) { if (y + r < H) c[x] += t[a + x]; if (y - r - 1 >= 0) c[x] -= t[b + x]; o[l + x] = c[x] / n; }
  }
  return o;
}

// Bords au pixel : la carte du modèle est grossière (un point pour plusieurs pixels). Dans chaque petite fenêtre, on cherche
// quel mélange des couleurs de la photo la reproduit le mieux (filtre guidé) : ses bords se calent sur ceux de la photo.
export function affiner(p, lab, W, H, r, eps = 16) {
  const N = W * H, I = [0, 1, 2].map((c) => { const v = new Float32Array(N); for (let i = 0; i < N; i++) v[i] = lab[i * 3 + c]; return v; });
  const fois = (a, b) => { const v = new Float32Array(N); for (let i = 0; i < N; i++) v[i] = a[i] * b[i]; return moyenne(v, W, H, r); };
  const mI = I.map((v) => moyenne(v, W, H, r)), mp = moyenne(p, W, H, r), mIp = I.map((v) => fois(v, p)), S = [[0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]].map(([a, b]) => fois(I[a], I[b]));
  const A = [0, 1, 2].map(() => new Float32Array(N)), B = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const u = mI[0][i], v = mI[1][i], w = mI[2][i], a = S[0][i] - u * u + eps, b = S[1][i] - u * v, c = S[2][i] - u * w, d = S[3][i] - v * v + eps, e = S[4][i] - v * w, f = S[5][i] - w * w + eps;
    const x = mIp[0][i] - u * mp[i], y = mIp[1][i] - v * mp[i], z = mIp[2][i] - w * mp[i];
    const ca = d * f - e * e, cb = c * e - b * f, cc = b * e - c * d, det = a * ca + b * cb + c * cc || 1;
    const k = (ca * x + cb * y + cc * z) / det, l = (cb * x + (a * f - c * c) * y + (b * c - a * e) * z) / det, m = (cc * x + (b * c - a * e) * y + (a * d - b * b) * z) / det;
    A[0][i] = k; A[1][i] = l; A[2][i] = m; B[i] = mp[i] - k * u - l * v - m * w;
  }
  const mA = A.map((v) => moyenne(v, W, H, r)), mB = moyenne(B, W, H, r), q = new Float32Array(N);
  for (let i = 0; i < N; i++) q[i] = mA[0][i] * I[0][i] + mA[1][i] * I[1][i] + mA[2][i] * I[2][i] + mB[i];
  return q;
}

// Partie la plus probable de chaque pixel
export function plusProbable(P, N) {
  const m = new Uint8Array(N);
  for (let i = 0; i < N; i++) { let b = 0, v = P[0][i]; for (let c = 1; c < NB; c++) if (P[c][i] > v) { v = P[c][i]; b = c; } m[i] = b; }
  return m;
}

// Morceaux d'un masque, du plus grand au plus petit : { num (numéro de morceau par pixel, -1 ailleurs), l: [{ n, x0, x1, y0, y1 }] }
export function morceaux(m, W, H) {
  const N = W * H, num = new Int32Array(N).fill(-1), pile = new Int32Array(N), l = [];
  for (let s = 0; s < N; s++) {
    if (!m[s] || num[s] >= 0) continue;
    const k = l.length, z = { k, n: 0, x0: W, x1: 0, y0: H, y1: 0 }; let sp = 0; pile[sp++] = s; num[s] = k;
    while (sp) {
      const i = pile[--sp], x = i % W, y = (i / W) | 0; z.n++;
      if (x < z.x0) z.x0 = x; if (x > z.x1) z.x1 = x; if (y < z.y0) z.y0 = y; if (y > z.y1) z.y1 = y;
      if (x > 0 && m[i - 1] && num[i - 1] < 0) { num[i - 1] = k; pile[sp++] = i - 1; }
      if (x < W - 1 && m[i + 1] && num[i + 1] < 0) { num[i + 1] = k; pile[sp++] = i + 1; }
      if (y > 0 && m[i - W] && num[i - W] < 0) { num[i - W] = k; pile[sp++] = i - W; }
      if (y < H - 1 && m[i + W] && num[i + W] < 0) { num[i + W] = k; pile[sp++] = i + W; }
    }
    l.push(z);
  }
  return { num, l };
}

// Mêmes morceaux, mais deux toits qui ne se touchent que par un mince passage (rive contre le toit du voisin) sont séparés :
// on amincit le masque, puis chaque morceau restant reprend sa place
function morceauxFrancs(m, W, H) {
  const N = W * H, mince = eroder(m, W, H, Math.max(2, Math.round(Math.max(W, H) * 0.008))), { num, l } = morceaux(mince, W, H);
  let front = []; for (let i = 0; i < N; i++) if (num[i] >= 0) { if (l[num[i]].n > N * 0.0008) front.push(i); else num[i] = -1; }
  while (front.length) {
    const suite = [];
    for (const i of front) { const x = i % W; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && m[j] && num[j] < 0) { num[j] = num[i]; suite.push(j); } }
    front = suite;
  }
  // morceaux trop minces pour rester après l'amincissement : gardés tels quels
  const reste = new Uint8Array(N); for (let i = 0; i < N; i++) reste[i] = m[i] && num[i] < 0 ? 1 : 0;
  const r = morceaux(reste, W, H), out = [...l.map((z, k) => ({ ...z, k, n: 0 })), ...r.l.map((z, k) => ({ ...z, k: l.length + k, n: 0 }))];
  for (const z of out) Object.assign(z, { x0: W, x1: 0, y0: H, y1: 0 });
  for (let i = 0; i < N; i++) { if (r.num[i] >= 0) num[i] = l.length + r.num[i]; if (num[i] < 0) continue; const z = out[num[i]], x = i % W, y = (i / W) | 0; z.n++; if (x < z.x0) z.x0 = x; if (x > z.x1) z.x1 = x; if (y < z.y0) z.y0 = y; if (y > z.y1) z.y1 = y; }
  return { num, l: out };
}

// Toit à couvrir : la maison photographiée, sans les toits des voisins ni ceux du fond. m : partie de chaque pixel ;
// D(i), si connue : profondeur (plus grande = plus près). → { toit: masque, cadre } ou null
export function toitDeLaMaison(m, W, H, D = null) {
  const N = W * H, u = new Uint8Array(N);
  // une cheminée ou une fenêtre de toit ne coupe pas le toit en deux ; une parabole au bout du toit ne le relie pas à celui du voisin
  for (let i = 0; i < N; i++) u[i] = m[i] === TOIT || m[i] === CHEMINEE ? 1 : 0;
  { const pose = new Uint8Array(N); for (let i = 0; i < N; i++) pose[i] = m[i] === POSE ? 1 : 0; const z = morceaux(pose, W, H), tour = z.l.map(() => 0), tuile = z.l.map(() => 0);
    for (let i = W; i < N - W; i++) if (pose[i]) for (const j of [i - 1, i + 1, i - W, i + W]) if (!pose[j]) { tour[z.num[i]]++; if (m[j] === TOIT) tuile[z.num[i]]++; }
    for (let i = 0; i < N; i++) if (pose[i] && tuile[z.num[i]] > 0.6 * tour[z.num[i]]) u[i] = 1; }
  // un poteau devant le toit non plus : trou mince, d'aplomb, au même endroit sur plusieurs rangées
  const trous = [], colonne = new Int32Array(W), mince = Math.max(3, Math.round(0.022 * W));
  for (let y = 0; y < H; y++) for (let x = 0, dernier = -1; x < W; x++) {
    if (!u[y * W + x]) continue;
    if (dernier >= 0 && x - dernier > 1 && x - dernier <= mince) { trous.push([y, dernier + 1, x]); colonne[(dernier + x) >> 1]++; }
    dernier = x;
  }
  for (const [y, a, b] of trous) { const c = (a - 1 + b) >> 1; if (colonne[c] + (colonne[c - 1] || 0) + (colonne[c + 1] || 0) > 0.05 * H) for (let x = a; x < b; x++) u[y * W + x] = 1; }
  const { num, l } = morceauxFrancs(u, W, H), tuiles = new Int32Array(l.length), px = l.map(() => []);
  for (let i = 0; i < N; i++) if (m[i] === TOIT) { const k = num[i]; tuiles[k]++; if (tuiles[k] % 7 === 0) px[k].push(i); }
  const vus = l.filter((z) => tuiles[z.k] > N * 0.0012); if (!vus.length) return null;
  // la maison principale : grande et vers le milieu de la photo
  const note = (z) => { const cx = (z.x0 + z.x1) / 2 / W - 0.5; return tuiles[z.k] * (1 - 1.1 * Math.abs(cx)); };
  const chef = vus.reduce((a, b) => (note(b) > note(a) ? b : a)); if (tuiles[chef.k] < N * 0.004) return null;
  const mediane = (k) => { const t = Float32Array.from(px[k], D).sort(); return t[t.length >> 1]; }, d0 = D ? mediane(chef.k) : 0, garde = new Uint8Array(l.length);
  for (const z of vus) {
    const part = tuiles[z.k] / tuiles[chef.k];
    if (z !== chef) {
      if (part < 0.012) continue;
      // coupé par le bord de la photo et bien plus petit : la maison d'à côté
      if ((z.x0 < 3 || z.x1 > W - 4) && part < 0.45) continue;
      if (D && px[z.k].length && mediane(z.k) < 0.55 * d0) continue;
    }
    garde[z.k] = 1;
  }
  const toit = new Uint8Array(N); let x0 = W, x1 = 0, y0 = H, y1 = 0;
  for (let i = 0; i < N; i++) if (m[i] === TOIT && garde[num[i]]) { toit[i] = 1; const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const e = 0.2 * Math.max(x1 - x0, y1 - y0);
  return { toit, cadre: [Math.max(0, x0 - e), Math.max(0, y0 - e), Math.min(W, x1 + 1 + e), Math.min(H, y1 + 1 + e)].map(Math.round) };
}

// Profondeur du pixel i d'une photo large de W, lue sur une passe
export const profondeurEn = ({ d, dw, dh, cadre: [x0, y0, x1, y1] }, W) => (i) => d[Math.min(dh - 1, ((((i / W) | 0) - y0) / (y1 - y0) * dh) | 0) * dw + Math.min(dw - 1, ((i % W - x0) / (x1 - x0) * dw) | 0)];

// Lucarnes et leurs abords : un bout de mur (façade, fenêtre) avec du toit des deux côtés à la même hauteur. La profondeur
// y change trop vite pour lire une pente : ces points suivront le versant voisin. → masque, élargi d'une demi-lucarne
export function abordsLucarnes(parties, toit, W, H) {
  const N = W * H, m = new Uint8Array(N), z = new Uint8Array(N); let x0 = W, x1 = 0;
  for (let i = 0; i < N; i++) if (toit[i]) { const x = i % W; if (x < x0) x0 = x; if (x > x1) x1 = x; }
  const large = 0.3 * (x1 - x0), { num } = morceaux(toit, W, H);
  for (let y = 0; y < H; y++) for (let x = x0, dernier = -1, dehors = 0; x <= x1; x++) {
    const i = y * W + x;
    if (toit[i]) { if (dernier >= 0 && x - dernier > 2 && x - dernier < large && !dehors && num[i] === num[y * W + dernier]) for (let u = dernier + 1; u < x; u++) if (parties[y * W + u] === MUR) m[y * W + u] = 1; dernier = x; dehors = 0; } else if (parties[i] === CIEL || parties[i] === VERT) dehors++;
  }
  for (const l of morceaux(m, W, H).l) {
    if (l.n < N * 0.0002) continue; const e = 0.45 * (l.x1 - l.x0), h = Math.min(0.5 * (l.y1 - l.y0), e);
    for (let y = Math.max(0, Math.round(l.y0 - e)); y < Math.min(H, l.y1 + h * 0.3); y++) for (let x = Math.max(0, Math.round(l.x0 - e)); x < Math.min(W, l.x1 + e); x++) z[y * W + x] = 1;
  }
  return z;
}

// Toit du voisin accolé : même pente, même rang, il a été pris dans la même face. Son faîtage est plus haut ou plus bas que
// celui de la maison, et il file jusqu'au bord de la photo. On coupe d'aplomb à l'endroit du décrochement, là où passe la rive.
function couperVoisin(m, q, W, H) {
  if (!q || !q.coins) return;
  const nb = 240, pas = (q.x1 - q.x0) / nb, haut = new Float32Array(nb).fill(NaN), bord = [false, false], rang = (x, y) => { const c = q.sur(x + 0.5, y + 0.5); return c ? [Math.floor((c[0] - q.x0) / pas), c[1]] : null; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (!m.masque[y * W + x]) continue; const c = rang(x, y); if (!c || c[0] < 0 || c[0] >= nb) continue; if (!(haut[c[0]] <= c[1])) haut[c[0]] = c[1]; if (x < 3) bord[c[0] < nb / 2 ? 0 : 1] = true; if (x > W - 4) bord[c[0] < nb / 2 ? 0 : 1] = true; }
  if (!bord[0] && !bord[1]) return;
  // faîtage de la maison : la droite presque horizontale qui touche le plus de colonnes
  const cols = [...haut.keys()].filter((b) => !Number.isNaN(haut[b])), tol = 0.03 * q.R; if (cols.length < 60) return; let best = null;
  for (let i = 0; i < cols.length; i += 3) for (let p = -5; p <= 5; p++) { const a = cols[i], pente = p * 0.012 * q.R / nb * 4; let n = 0; for (const b of cols) if (Math.abs(haut[b] - haut[a] - pente * (b - a)) < tol) n++; n -= Math.abs(p) * 0.6; if (!best || n > best.n) best = { n, a, pente }; }
  const ecart = (b) => haut[b] - haut[best.a] - best.pente * (b - best.a), sur = cols.filter((b) => Math.abs(ecart(b)) < tol); if (sur.length < 0.4 * cols.length) return;
  for (const cote of [0, 1]) {
    if (!bord[cote]) continue; const sens = cote ? 1 : -1; let fin = cote ? sur[sur.length - 1] : sur[0];
    // bouts isolés de la même hauteur (cheminée du voisin…) : la maison s'arrête où la ligne n'est plus suivie
    for (;;) { const l = sur.filter((b) => (fin - b) * sens >= 0 && (fin - b) * sens < 24); if (l.length >= 14 || !l.length) break; const suite = sur.filter((b) => (fin - b) * sens > 0); if (!suite.length) break; fin = cote ? suite[suite.length - 1] : suite[0]; }
    const reste = cols.filter((b) => (b - fin) * sens > 0), long = cote ? fin - sur[0] : sur[sur.length - 1] - fin; if (reste.length < 6 || reste.length > 0.45 * long) continue;
    // un décrochement franc, pas un arêtier qui descend petit à petit
    const pres = reste.filter((b) => (b - fin) * sens < 8).map((b) => Math.abs(ecart(b))).sort((a, b) => a - b), tous = reste.map((b) => Math.abs(ecart(b))).sort((a, b) => a - b); if (!(pres[pres.length >> 1] > 0.05 * q.R) || tous[tous.length >> 1] < 0.05 * q.R) continue;
    let n = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (!m.masque[i]) continue; const c = rang(x, y); if (c && (c[0] - fin) * sens > 0) { m.masque[i] = 0; n++; } }
    m.aire -= n;
  }
}

// Une fenêtre de toit ou un panneau solaire est un rectangle posé dans la pente : le contour hésitant du modèle est remplacé
// par ce rectangle, vu en perspective. Modifie les masques et les parties ; rend les coins de chaque rectangle, par versant.
function redresserFenetres({ W, H, parties, masques, reperes }) {
  const N = W * H, plats = masques.map(() => []), pose = new Uint8Array(N), qui = new Int8Array(N).fill(-1); for (let i = 0; i < N; i++) pose[i] = parties[i] === POSE ? 1 : 0;
  masques.forEach(({ masque }, k) => { for (let i = 0; i < N; i++) if (masque[i]) qui[i] = k; });
  const { num, l } = morceaux(pose, W, H), px = l.map(() => []), tour = l.map(() => 0), pres = l.map(() => masques.map(() => 0));
  for (let i = W; i < N - W; i++) if (pose[i]) { px[num[i]].push(i); for (const j of [i - 1, i + 1, i - W, i + W]) if (!pose[j]) { tour[num[i]]++; if (qui[j] >= 0) pres[num[i]][qui[j]]++; } }
  for (const z of l) {
    const v = pres[z.k], k = v.indexOf(Math.max(...v)), q = reperes[k]; if (z.n < 20 || !q || !q.coins || v[k] < 0.6 * tour[z.k]) continue;
    const c = px[z.k].map((i) => q.sur(i % W + 0.5, ((i / W) | 0) + 0.5)).filter((p) => p), bornes = [0, 1].map((a) => etendue(Float32Array.from(c, (p) => p[a])));
    const dans = (x, y) => { const p = q.sur(x + 0.5, y + 0.5); return p && p[0] >= bornes[0][0] && p[0] <= bornes[0][1] && p[1] >= bornes[1][0] && p[1] <= bornes[1][1]; };
    const e = Math.round(0.4 * Math.max(z.x1 - z.x0, z.y1 - z.y0)) + 2, r = []; let plein = 0;
    for (let y = Math.max(0, z.y0 - e); y <= Math.min(H - 1, z.y1 + e); y++) for (let x = Math.max(0, z.x0 - e); x <= Math.min(W - 1, z.x1 + e); x++) if (dans(x, y)) { const i = y * W + x; r.push(i); if (pose[i] && num[i] === z.k) plein++; }
    if (plein < 0.62 * r.length) continue; // en L, ou plusieurs objets d'un tenant : contour gardé
    for (const i of px[z.k]) { parties[i] = TOIT; if (!masques[k].masque[i]) { masques[k].masque[i] = 1; masques[k].aire++; } }
    for (const i of r) if (parties[i] === TOIT) { parties[i] = POSE; for (const m of masques) if (m.masque[i]) { m.masque[i] = 0; m.aire--; } }
    const [[u0, u1], [v0, v1]] = bornes, coins = [q.versPhoto(u0, v0), q.versPhoto(u1, v0), q.versPhoto(u1, v1), q.versPhoto(u0, v1)]; if (coins.every((p) => p)) plats[k].push(coins);
  }
  return plats;
}
// D'où à où va un objet le long d'un axe : là où il est au moins à moitié aussi épais qu'en son milieu
function etendue(t) {
  t.sort(); const a = t[(t.length * 0.01) | 0], b = t[Math.min(t.length - 1, (t.length * 0.99) | 0)], nb = Math.max(6, Math.min(40, Math.round(Math.sqrt(t.length)))), n = new Float32Array(nb), pas = (b - a) / nb || 1;
  for (const v of t) { const k = Math.floor((v - a) / pas); if (k >= 0 && k < nb) n[k]++; }
  const seuil = 0.5 * Float32Array.from(n).sort()[(nb * 0.6) | 0]; let i = 0, j = nb - 1; while (i < j && n[i] < seuil) i++; while (j > i && n[j] < seuil) j--;
  return [a + i * pas, a + (j + 1) * pas];
}

// Une rive prolongée tout droit coupe ce qui dépasse. Le toit du voisin, qui file jusqu'au bord de la photo, s'en va ; une
// partie de la même maison (garage plus bas, aile) est rendue.
function trierCoupes(m, avant, W, H) {
  const N = W * H, coupe = new Uint8Array(N); let n = 0; for (let i = 0; i < N; i++) if (avant[i] && !m.masque[i]) { coupe[i] = 1; n++; } if (!n) return;
  const { num, l } = morceaux(m.masque, W, H), grand = Math.max(...l.map((z) => z.n)), voisin = l.map((z) => (z.x0 < 3 || z.x1 > W - 4) && z.n < 0.45 * grand), c = morceaux(coupe, W, H), part = c.l.map(() => false);
  for (let i = W; i < N - W; i++) if (c.num[i] >= 0) for (const j of [i - 1, i + 1, i - W, i + W]) if (num[j] >= 0 && voisin[num[j]]) part[c.num[i]] = true;
  for (let i = 0; i < N; i++) { if (num[i] >= 0 && voisin[num[i]] && part.some((v) => v)) { m.masque[i] = 0; m.aire--; } if (c.num[i] >= 0 && !part[c.num[i]]) { m.masque[i] = 1; m.aire++; } }
}

// Du modèle aux faces : { W, H, lab, lum, passes: [{ d, dw, dh, p, w, h, cadre }] } → { masques, reperes, aretes, lucarnes,
// plats (fenêtres de toit et panneaux, par versant), parties } ou null
export function facesParParties({ W, H, lab, lum, passes }) {
  const N = W * H, P = assembler(passes, W, H), loin = passes[0], fin = passes[passes.length - 1];
  // un point de la carte couvre plusieurs pixels : la fenêtre en prend deux de chaque côté
  const pas = (fin.cadre[2] - fin.cadre[0]) / fin.w, net = affiner(Float32Array.from(P[TOIT], (v) => v / 255), lab, W, H, Math.max(2, Math.round(2 * pas)));
  for (let i = 0; i < N; i++) if (P[TOIT][i] > 12 && P[TOIT][i] < 243) { const v = Math.max(0, Math.min(255, Math.round(255 * net[i]))), r = 255 - P[TOIT][i], k = (255 - v) / r; P[TOIT][i] = v; for (let c = 0; c < NB; c++) if (c !== TOIT) P[c][i] *= k; }
  const parties = plusProbable(P, N);
  const maison = toitDeLaMaison(parties, W, H, profondeurEn(loin, W)); if (!maison) return null;
  const { toit } = maison, carte = new Float32Array(N), garde = new Uint8Array(N), ciel = new Uint8Array(N), autre = new Uint8Array(N);
  // toits laissés de côté (voisin, fond) : ni versant, ni tuile
  for (let i = 0; i < N; i++) { if (parties[i] === TOIT && !toit[i]) autre[i] = 1; if (parties[i] === CIEL) ciel[i] = 1; }
  for (let i = 0; i < N; i++) { if (!autre[i]) carte[i] = (P[TOIT][i] + P[POSE][i]) / 255; if (!toit[i] && (autre[i] || P[TOIT][i] < 76)) garde[i] = 1; }
  let V = analyserVersants(fin.d, fin.dw, fin.dh, carte, fin.cadre, W, H);
  if (!V) return null;
  const abords = abordsLucarnes(parties, toit, W, H), entier = new Uint8Array(N); for (let i = 0; i < N; i++) entier[i] = toit[i] || parties[i] === POSE || parties[i] === CHEMINEE || (abords[i] && parties[i] === MUR) ? 1 : 0;
  V = reunirVersants(V, morceaux(entier, W, H).num, abords, W, H);
  const corps = new Uint8Array(N); for (let i = 0; i < N; i++) corps[i] = toit[i] || parties[i] === POSE || parties[i] === CHEMINEE ? 1 : 0;
  const fixe = eroder(toit, W, H, Math.max(2, Math.round(Math.max(W, H) * 0.007)));
  const T = toitParParties({ toit, corps, fixe, garde, lab, W, H, V }); if (!T.masques.length) return null; V = T.V;
  const { masques, lignes, regle } = T, reperes = reperesVersants({ lum, W, H, V, masques, lignes });
  masques.forEach((m, k) => couperVoisin(m, reperes[k], W, H));
  const plats = redresserFenetres({ W, H, parties, masques, reperes });
  // bas du toit au ras de la gouttière, d'après les couleurs de cette photo
  const murs = new Uint8Array(N); for (let i = 0; i < N; i++) murs[i] = parties[i] === MUR || parties[i] === GOUTTIERE || parties[i] === RESTE ? 1 : 0;
  finirEgout({ W, H, masques, reperes, lab, exclu: garde, murs, ciel });
  const avant = masques.map((m) => Uint8Array.from(m.masque)), aretes = prolongerBords({ W, H, masques, reperes, aretes: aretesVersants({ W, H, masques, lignes, regle, ciel, reperes }) });
  masques.forEach((m, k) => trierCoupes(m, avant[k], W, H));
  const tout = new Uint8Array(N); for (const m of masques) for (let i = 0; i < N; i++) if (m.masque[i]) tout[i] = 1;
  // le bas d'une fenêtre de toit ou d'un panneau n'est pas un égout de lucarne
  const plein = new Uint8Array(N); for (let i = 0; i < N; i++) plein[i] = tout[i] || (parties[i] === POSE || parties[i] === CHEMINEE) ? 1 : 0;
  const lucarnes = petitsToits({ lab, toit: plein, ciel, W, H, masques, reperes });
  return { masques, reperes, aretes, lucarnes, plats, parties, P, toit: tout, V, lignes };
}

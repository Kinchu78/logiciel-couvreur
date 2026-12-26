import { eroder, analyserVersants, toitParParties, reperesVersants, aretesVersants, reunirVersants } from './versants.js';
import { finirEgout, finirFaitage } from './egout.js';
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
// D(i), si connue : profondeur (plus grande = plus près). → { toit: masque, boite (autour du toit), cadre (avec de la marge) } ou null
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
  const mediane = (k) => { const t = Float32Array.from(px[k], D).sort(); return t[t.length >> 1]; }, d0 = D ? mediane(chef.k) : 0, garde = new Uint8Array(l.length), loin = [];
  for (const z of vus) {
    const part = tuiles[z.k] / tuiles[chef.k];
    if (z !== chef) {
      if (part < 0.012) continue;
      // coupé par le bord de la photo et bien plus petit : la maison d'à côté
      if ((z.x0 < 3 || z.x1 > W - 4) && part < 0.45) continue;
      if (D && px[z.k].length && mediane(z.k) < 0.55 * d0) { loin.push(z); continue; }
    }
    garde[z.k] = 1;
  }
  // la dernière aile d'une longue maison est loin du corps principal, mais tout près de l'aile d'avant : elle en fait partie
  for (const z of loin) {
    const d = mediane(z.k); if (d < 0.42 * d0) continue;
    if (vus.some((v) => v !== chef && garde[v.k] && d > 0.68 * mediane(v.k) && Math.max(v.x0 - z.x1, z.x0 - v.x1) < 0.03 * W && Math.max(v.y0 - z.y1, z.y0 - v.y1) < 0.03 * H)) garde[z.k] = 1;
  }
  const toit = new Uint8Array(N); let x0 = W, x1 = 0, y0 = H, y1 = 0;
  for (let i = 0; i < N; i++) if (m[i] === TOIT && garde[num[i]]) { toit[i] = 1; const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const e = 0.2 * Math.max(x1 - x0, y1 - y0);
  return { toit, boite: [x0, y0, x1 + 1, y1 + 1], cadre: [Math.max(0, x0 - e), Math.max(0, y0 - e), Math.min(W, x1 + 1 + e), Math.min(H, y1 + 1 + e)].map(Math.round) };
}

// Lectures de près, pour les petites choses (lucarnes, cheminées, fenêtres de toit, gouttière) : le toit en deux moitiés qui
// se recouvrent, ou en une fois s'il n'est pas plus large que haut → cadres
export function lecturesDePres([x0, y0, x1, y1], W, H) {
  const e = 0.08 * Math.max(x1 - x0, y1 - y0), a = Math.max(0, x0 - e), b = Math.max(0, y0 - e), c = Math.min(W, x1 + e), d = Math.min(H, y1 + e), l = c - a, h = d - b;
  const cadres = l > 1.2 * h ? [[a, b, a + 0.58 * l, d], [c - 0.58 * l, b, c, d]] : h > 1.2 * l ? [[a, b, c, b + 0.58 * h], [a, d - 0.58 * h, c, d]] : [[a, b, c, d]];
  return cadres.map((r) => r.map(Math.round));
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
    // un décrochement franc, puis un autre faîtage : un arêtier, lui, descend petit à petit
    const milieu = (l) => l.map((b) => Math.abs(ecart(b))).sort((c, d) => c - d)[l.length >> 1] || 0, pres = milieu(reste.filter((b) => (b - fin) * sens < 6)), loin = milieu(reste); if (loin < 0.05 * q.R || pres < 0.5 * loin) continue;
    // l'autre faîtage est une ligne lui aussi, pas un bord qui s'en va en biais
    const t = reste.map(ecart).sort((c, d) => c - d), plat = t[(t.length * 0.8) | 0] - t[(t.length * 0.2) | 0]; if (plat > 0.35 * loin) continue;
    const z = []; let touche = false; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (!m.masque[i]) continue; const c = rang(x, y); if (c && (c[0] - fin) * sens > 0) { z.push(i); if (x < 3 || x > W - 4) touche = true; } }
    if (!touche) continue; const n = z.length; for (const i of z) m.masque[i] = 0;
    m.aire -= n;
  }
}

// Toit d'une autre maison qui dépasse derrière le faîtage : la profondeur y est bien plus grande que ne le veut la pente du
// versant. On coupe au faîtage, lu juste à côté.
function couperFond(m, q, V, W, H) {
  if (!q || !q.coins) return; const N = W * H, { D, w, h, g } = V, [a, b, c] = V.plans[m.plan].p, z = new Uint8Array(N), r = new Float32Array(N), G = Math.max(W, H);
  for (let i = 0; i < N; i++) if (m.masque[i]) { const x = Math.min(w - 1, Math.max(0, Math.round((i % W - g.x0) / g.e - 0.5))), y = Math.min(h - 1, Math.max(0, Math.round((((i / W) | 0) - g.y0) / g.e - 0.5))); r[i] = (a * x + b * y + c) / Math.max(1e-6, D[y * w + x]); if (r[i] > 1.3) z[i] = 1; }
  const { num, l } = morceaux(eroder(z, W, H, Math.max(2, Math.round(G * 0.007))), W, H), nb = 200, pas = (q.x1 - q.x0) / nb, haut = new Float32Array(nb).fill(NaN), ou = (i) => { const p = q.sur(i % W + 0.5, ((i / W) | 0) + 0.5); return p && [Math.floor((p[0] - q.x0) / pas), p[1]]; };
  const loin = l.filter((t) => { if (t.n < 0.0002 * N || t.n > 0.08 * m.aire || t.x0 < 3 || t.y0 < 3 || t.x1 > W - 4) return false; const v = []; for (let i = 0; i < N; i++) if (num[i] === t.k) v.push(r[i]); return v.sort((s, u) => s - u)[v.length >> 1] > 2.2; }); if (!loin.length) return;
  for (let i = 0; i < N; i++) if (m.masque[i]) { const p = ou(i); if (p && p[0] >= 0 && p[0] < nb && !(haut[p[0]] <= p[1])) haut[p[0]] = p[1]; }
  for (const t of loin) {
    let u0 = nb, u1 = 0; for (let i = 0; i < N; i++) if (num[i] === t.k) { const p = ou(i); if (p) { u0 = Math.min(u0, p[0]); u1 = Math.max(u1, p[0]); } }
    // le fond déborde un peu de la tache nette
    u0 -= 4; u1 += 4; const pres = [...haut.keys()].filter((k) => !Number.isNaN(haut[k]) && ((k < u0 && k > u0 - 0.2 * nb) || (k > u1 && k < u1 + 0.2 * nb))).map((k) => haut[k]).sort((s, u) => s - u); if (pres.length < 8) continue;
    const faitage = pres[pres.length >> 1]; for (let i = 0; i < N; i++) if (m.masque[i]) { const p = ou(i); if (p && p[0] >= u0 - 0.1 * nb && p[0] <= u1 + 0.1 * nb && p[1] < faitage - (p[0] < u0 || p[0] > u1 ? 0.03 * (q.y1 - q.y0) : 0)) { m.masque[i] = 0; m.aire--; } }
  }
}

// Vu de près, un arêtier passe parfois pour une cheminée ou un panneau : une longue bande de la même couleur que les tuiles d'à côté
// est du toit. Mesuré sur 93 photos : 3 d'écart de couleur pour un arêtier, 11 et plus pour une vraie cheminée ou un vrai panneau.
function oterFauxObjets(parties, lab, W, H) {
  const N = W * H, u = new Uint8Array(N); for (let i = 0; i < N; i++) u[i] = parties[i] === POSE || parties[i] === CHEMINEE ? 1 : 0;
  const { num, l } = morceaux(u, W, H), px = l.map(() => []); for (let i = 0; i < N; i++) if (u[i]) px[num[i]].push(i);
  const milieu = (t) => [0, 1, 2].map((a) => { const v = Float32Array.from(t, (i) => lab[i * 3 + a]).sort(); return v[v.length >> 1]; });
  for (const z of l) {
    if (z.n < 30) continue;
    const p = px[z.k]; let mx = 0, my = 0, xx = 0, yy = 0, xy = 0;
    for (const i of p) { mx += i % W; my += (i / W) | 0; } mx /= z.n; my /= z.n;
    for (const i of p) { const x = i % W - mx, y = ((i / W) | 0) - my; xx += x * x; yy += y * y; xy += x * y; }
    const t = (xx + yy) / 2 / z.n, d = Math.sqrt(Math.max(0, t * t - (xx * yy - xy * xy) / z.n / z.n));
    if (t + d < 17.6 * Math.max(0.1, t - d)) continue; // longueur < 4,2 fois la largeur : pas une bande
    const e = Math.max(4, Math.round(0.02 * Math.max(W, H))), autour = [];
    for (let y = Math.max(0, z.y0 - e); y <= Math.min(H - 1, z.y1 + e); y += 2) for (let x = Math.max(0, z.x0 - e); x <= Math.min(W - 1, z.x1 + e); x += 2) if (parties[y * W + x] === TOIT) autour.push(y * W + x);
    if (autour.length < 20) continue;
    const A = milieu(p), B = milieu(autour);
    if (Math.hypot(...A.map((v, a) => v - B[a])) < 7) for (const i of p) parties[i] = TOIT;
  }
}

// Une planche de rive ou un bandeau blanc, contre le mur d'une lucarne ou sous l'égout, est prise de loin pour du toit. Bien plus
// claire que les tuiles de cette photo et sans couleur, elle touche le mur : elle va avec lui.
function oterPlanches(parties, lab, W, H) {
  const N = W * H, L = []; for (let i = 0; i < N; i += 3) if (parties[i] === TOIT) L.push(lab[i * 3]); if (L.length < 100) return;
  const clair = Math.max(68, Float32Array.from(L).sort()[L.length >> 1] + 25), u = new Uint8Array(N);
  for (let i = 0; i < N; i++) if ((parties[i] === TOIT || parties[i] === GOUTTIERE) && lab[i * 3] > clair && Math.hypot(lab[i * 3 + 1], lab[i * 3 + 2]) < 16) u[i] = 1;
  const { num, l } = morceaux(u, W, H), mur = l.map(() => 0), tour = l.map(() => 0);
  for (let i = W; i < N - W; i++) { const k = num[i]; if (k < 0) continue; for (const j of [i - 1, i + 1, i - W, i + W]) if (num[j] !== k) { tour[k]++; if (parties[j] === MUR) mur[k]++; } }
  const planche = l.map((z, k) => z.n > Math.max(30, 5e-5 * N) && mur[k] > 0.2 * tour[k]);
  for (let i = 0; i < N; i++) if (num[i] >= 0 && planche[num[i]]) parties[i] = MUR;
}

// Une fenêtre de toit ou un panneau solaire est un rectangle posé dans la pente : le contour hésitant du modèle est remplacé
// par ce rectangle, vu en perspective. Modifie les masques et les parties ; rend les coins de chaque rectangle, par versant.
function redresserFenetres({ W, H, lab, parties, masques, reperes }) {
  const N = W * H, plats = masques.map(() => []), pose = new Uint8Array(N), qui = new Int8Array(N).fill(-1); for (let i = 0; i < N; i++) pose[i] = parties[i] === POSE ? 1 : 0;
  masques.forEach(({ masque }, k) => { for (let i = 0; i < N; i++) if (masque[i]) qui[i] = k; });
  const { num, l } = morceaux(pose, W, H), px = l.map(() => []), tour = l.map(() => 0), pres = l.map(() => masques.map(() => 0));
  for (let i = W; i < N - W; i++) if (pose[i]) { px[num[i]].push(i); for (const j of [i - 1, i + 1, i - W, i + W]) if (!pose[j]) { tour[num[i]]++; if (qui[j] >= 0) pres[num[i]][qui[j]]++; } }
  // rectangle, dans le plan du versant, d'un ensemble de points, et part de ce rectangle qu'ils remplissent
  const cadrer = (l, q) => {
    const s = new Uint8Array(N), c = []; let x0 = W, x1 = 0, y0 = H, y1 = 0;
    for (const i of l) { const x = i % W, y = (i / W) | 0, p = q.sur(x + 0.5, y + 0.5); s[i] = 1; if (p) c.push(p); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const bornes = [0, 1].map((a) => etendue(Float32Array.from(c, (p) => p[a]))), e = Math.round(0.4 * Math.max(x1 - x0, y1 - y0)) + 2, r = []; let plein = 0;
    for (let y = Math.max(0, y0 - e); y <= Math.min(H - 1, y1 + e); y++) for (let x = Math.max(0, x0 - e); x <= Math.min(W - 1, x1 + e); x++) { const p = q.sur(x + 0.5, y + 0.5); if (p && p[0] >= bornes[0][0] && p[0] <= bornes[0][1] && p[1] >= bornes[1][0] && p[1] <= bornes[1][1]) { r.push(y * W + x); plein += s[y * W + x]; } }
    return { l, bornes, r, plein: plein / (r.length || 1) };
  };
  // panneaux trouvés à moitié : la zone s'étend à ce qui a leur couleur plutôt que celle des tuiles
  const etendre = (l, m) => {
    const med = (t, a) => { const v = Float32Array.from(t, (i) => lab[i * 3 + a]).sort(); return v[v.length >> 1]; }, tuile = []; for (let i = 0; i < N; i += 5) if (m[i]) tuile.push(i);
    const A = [0, 1, 2].map((a) => med(l, a)), B = [0, 1, 2].map((a) => med(tuile, a)), ecart = (i, C) => Math.hypot(lab[i * 3] - C[0], lab[i * 3 + 1] - C[1], lab[i * 3 + 2] - C[2]); if (Math.hypot(...A.map((v, a) => v - B[a])) < 9) return l;
    const s = new Uint8Array(N), out = l.slice(); for (const i of l) s[i] = 1;
    for (let j = 0; j < out.length && out.length <= 4 * l.length; j++) { const i = out[j], x = i % W; for (const v of [x > 1 ? i - 1 : -1, x > 2 ? i - 2 : -1, x < W - 2 ? i + 1 : -1, x < W - 3 ? i + 2 : -1, i - W, i + W, i - 2 * W, i + 2 * W]) if (v >= 0 && v < N && !s[v] && (m[v] || pose[v]) && (pose[v] || ecart(v, A) < 0.8 * ecart(v, B))) { s[v] = 1; out.push(v); } }
    return out;
  };
  const pris = new Uint8Array(l.length);
  for (const z of l.sort((a, b) => b.n - a.n)) {
    const v = pres[z.k], k = v.indexOf(Math.max(...v)), q = reperes[k]; if (pris[z.k] || z.n < 20 || !q || !q.coins || v[k] < 0.6 * tour[z.k]) continue;
    let f = cadrer(px[z.k], q);
    if (z.n > 0.0008 * N && lab) { const g = etendre(px[z.k], masques[k].masque), h = g.length > 1.1 * z.n ? cadrer(g, q) : f;  if (g.length < 4 * z.n && h.plein > 0.75 && h.plein > f.plein - 0.12) f = h; }
    const { bornes, r } = f; if (f.plein < 0.62) continue; // en L, ou plusieurs objets d'un tenant : contour gardé
    for (const i of f.l) { if (pose[i]) pris[num[i]] = 1; parties[i] = TOIT; if (!masques[k].masque[i]) { masques[k].masque[i] = 1; masques[k].aire++; } }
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

// L'égout est droit : une bosse étroite qui descend plus bas que lui des deux côtés (ombre sous le toit, bout de gouttière)
// n'est pas du toit. On l'enlève ; un décroché plus large (appentis, aile plus basse) reste.
function lisserEgout(m, q, parties, note, W, H) {
  if (!q || !q.coins) return; const N = W * H, nb = 240, pas = (q.x1 - q.x0) / nb, R = q.y1 - q.y0, bas = new Float32Array(nb).fill(NaN), der = new Int32Array(nb), num = new Int16Array(N).fill(-1), v = new Float32Array(N);
  for (let i = 0; i < N; i++) if (m.masque[i]) { const p = q.sur(i % W + 0.5, ((i / W) | 0) + 0.5); if (!p) continue; const b = Math.floor((p[0] - q.x0) / pas); if (b < 0 || b >= nb) continue; num[i] = b; v[i] = p[1]; if (!(bas[b] >= p[1])) { bas[b] = p[1]; der[b] = i; } }
  const l = Math.round(0.14 * nb), mini = new Float32Array(nb).fill(NaN), net = new Float32Array(nb).fill(NaN);
  for (let b = 0; b + l <= nb; b++) { let t = Infinity; for (let c = b; c < b + l; c++) if (bas[c] < t) t = bas[c]; mini[b] = t; }
  for (let b = 0; b < nb; b++) for (let c = Math.max(0, b - l + 1); c <= Math.min(b, nb - l); c++) if (!(net[b] >= mini[c])) net[b] = mini[c];
  // un bout de toit plus bas que ses voisins, entre deux lucarnes par exemple, reste : sa propre gouttière est juste en dessous,
  // ou le modèle y voit du toit sans hésiter (« note », de 0 à 255)
  const trop = new Uint8Array(nb), g = Math.max(4, Math.round(0.012 * Math.max(W, H)));
  for (let b = 0; b < nb; b++) {
    const e = bas[b] - net[b]; if (!(e > 0.008 * R && e < 0.2 * R)) continue;
    let c = b; while (c + 1 < nb && bas[c + 1] - net[c + 1] > 0.008 * R && bas[c + 1] - net[c + 1] < 0.2 * R) c++;
    let sous = 0, haut = 0; for (let t = b; t <= c; t++) { haut += (bas[t] - net[t]) / (c - b + 1); for (let y = 1; y <= g; y++) if (parties[der[t] + y * W] === GOUTTIERE) { sous++; break; } }
    const sur = []; if (haut >= 0.08 * R) for (let i = 0; i < N; i++) if (num[i] >= b && num[i] <= c && v[i] > net[num[i]]) sur.push(note[i]);
    if (haut < 0.08 * R || (sous < 0.35 * (c - b + 1) && Float32Array.from(sur).sort()[sur.length >> 1] < 198)) trop.fill(1, b, c + 1);
    b = c;
  }
  for (let i = 0; i < N; i++) { const b = num[i]; if (b >= 0 && trop[b] && v[i] > net[b]) { m.masque[i] = 0; m.aire--; } }
}

// Une rive prolongée tout droit coupe ce qui dépasse. Le toit du voisin, qui file jusqu'au bord de la photo, s'en va ; une
// partie de la même maison (garage plus bas, aile) est rendue.
function trierCoupes(m, avant, W, H) {
  const N = W * H, coupe = new Uint8Array(N); let n = 0; for (let i = 0; i < N; i++) if (avant[i] && !m.masque[i]) { coupe[i] = 1; n++; } if (!n) return;
  const { num, l } = morceaux(m.masque, W, H), grand = Math.max(...l.map((z) => z.n)), voisin = l.map((z) => (z.x0 < 3 || z.x1 > W - 4) && z.n < 0.45 * grand), c = morceaux(coupe, W, H), part = c.l.map(() => false);
  for (let i = W; i < N - W; i++) if (c.num[i] >= 0) for (const j of [i - 1, i + 1, i - W, i + W]) if (num[j] >= 0 && voisin[num[j]]) part[c.num[i]] = true;
  for (let i = 0; i < N; i++) { if (num[i] >= 0 && voisin[num[i]] && part.some((v) => v)) { m.masque[i] = 0; m.aire--; } if (c.num[i] >= 0 && !part[c.num[i]]) { m.masque[i] = 1; m.aire++; } }
}

// Du modèle aux faces : { W, H, lab, lum, passes: [{ d, dw, dh, p, w, h, cadre }] : photo entière, maison (sa profondeur
// donne les pentes), lectures de près } → { masques, reperes, aretes, lucarnes,
// plats (fenêtres de toit et panneaux, par versant), parties } ou null
export function facesParParties({ W, H, lab, lum, passes }) {
  const N = W * H, P = assembler(passes, W, H), loin = passes[0], fin = passes[1] || loin, pres = passes[passes.length - 1];
  // un point de la carte couvre plusieurs pixels : la fenêtre en prend deux de chaque côté
  const pas = (pres.cadre[2] - pres.cadre[0]) / pres.w, net = affiner(Float32Array.from(P[TOIT], (v) => v / 255), lab, W, H, Math.max(2, Math.round(2 * pas)));
  for (let i = 0; i < N; i++) if (P[TOIT][i] > 12 && P[TOIT][i] < 243) { const v = Math.max(0, Math.min(255, Math.round(255 * net[i]))), r = 255 - P[TOIT][i], k = (255 - v) / r; P[TOIT][i] = v; for (let c = 0; c < NB; c++) if (c !== TOIT) P[c][i] *= k; }
  const parties = plusProbable(P, N);
  // une vitre ou un panneau est gris, noir ou bleu : une tache jaune, orange ou rouge est du bois ou de la terre cuite, donc du toit
  { const pose = new Uint8Array(N); for (let i = 0; i < N; i++) pose[i] = parties[i] === POSE ? 1 : 0; const { num, l } = morceaux(pose, W, H), a = l.map(() => 0), b = l.map(() => 0);
    for (let i = 0; i < N; i++) if (pose[i]) { a[num[i]] += lab[i * 3 + 1]; b[num[i]] += lab[i * 3 + 2]; }
    for (let i = 0; i < N; i++) if (pose[i]) { const k = num[i], n = l[k].n; if (b[k] > 15 * n && Math.hypot(a[k], b[k]) > 25 * n) parties[i] = TOIT; } }
  oterFauxObjets(parties, lab, W, H);
  oterPlanches(parties, lab, W, H);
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
  masques.forEach((m, k) => couperFond(m, reperes[k], V, W, H));
  const plats = redresserFenetres({ W, H, lab, parties, masques, reperes });
  // bas du toit au ras de la gouttière, d'après les couleurs de cette photo
  const murs = new Uint8Array(N); for (let i = 0; i < N; i++) murs[i] = parties[i] === MUR || parties[i] === GOUTTIERE || parties[i] === RESTE ? 1 : 0;
  finirEgout({ W, H, masques, reperes, lab, exclu: garde, murs, ciel });
  // (un petit versant a un repère trop incertain)
  const grand = Math.max(...masques.map((m) => m.aire)), gros = masques.map((m) => m.aire > 0.2 * grand);
  masques.forEach((m, k) => { if (gros[k]) lisserEgout(m, reperes[k], parties, P[TOIT], W, H); }); finirFaitage({ W, H, masques, reperes: reperes.map((q, k) => (gros[k] ? q : null)) });
  const avant = masques.map((m) => Uint8Array.from(m.masque)), aretes = prolongerBords({ W, H, masques, reperes, aretes: aretesVersants({ W, H, masques, lignes, regle, ciel, reperes }) });
  masques.forEach((m, k) => trierCoupes(m, avant[k], W, H));
  const tout = new Uint8Array(N); for (const m of masques) for (let i = 0; i < N; i++) if (m.masque[i]) tout[i] = 1;
  // le bas d'une fenêtre de toit ou d'un panneau n'est pas un égout de lucarne
  const plein = new Uint8Array(N); for (let i = 0; i < N; i++) plein[i] = tout[i] || (parties[i] === POSE || parties[i] === CHEMINEE) ? 1 : 0;
  const lucarnes = petitsToits({ lab, toit: plein, ciel, W, H, masques, reperes });
  return { masques, reperes, aretes, lucarnes, plats, parties, P, toit: tout, V, lignes };
}

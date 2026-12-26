// Bord du toit au pixel près. Le masque des tuiles s'arrête souvent quelques pixels avant ou après le vrai bord : il
// reste alors un liseré d'anciennes tuiles, ou un bord en dents de scie. On relit donc la photo en travers du contour :
// d'un côté la couleur du toit, de l'autre celle de ce qu'il y a derrière (ciel, gouttière, solin). Le vrai bord est là
// où l'on passe de l'une à l'autre. Les positions voisines sont ensuite alignées, pour un bord net et régulier.
const DEDANS = 3, PAS = 0.5, SEUIL = 0.36;

const ecart = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
const teinte = (p) => { const s = p[0] + p[1] + p[2] + 30; return [p[0] / s, p[1] / s, p[2] / s]; };

// un pixel du bord = une part de fond B + de la tuile F plus ou moins éclairée (moindres carrés, 0 <= part <= 1.05)
function doser(p, B, F) {
  let bb = 0, ff = 0, bf = 0, pb = 0, pf = 0;
  for (let g = 0; g < 3; g++) { bb += B[g] * B[g]; ff += F[g] * F[g]; bf += B[g] * F[g]; pb += p[g] * B[g]; pf += p[g] * F[g]; }
  const det = bb * ff - bf * bf, f = Math.min(1.05, Math.max(0, det > 1e-6 * bb * ff ? (pb * ff - pf * bf) / det : 1)), h = Math.min(3, Math.max(0, (pf - f * bf) / (ff + 1)));
  let e = 0, n = 1; for (let g = 0; g < 3; g++) { e += (p[g] - f * B[g] - h * F[g]) ** 2; n += p[g] * p[g]; }
  return { part: f, tuile: h, erreur: Math.sqrt(e / n) };
}

// src : pixels de la photo ; couvre : masque 0..1 ; actif(i) : ce morceau de contour doit être relu
// fin : le masque suit déjà la photo au pixel près ; le bord ne bouge alors que d'un pixel ou deux et les coins restent vifs
// rend { alpha, fond } : part de tuile neuve par pixel, et photo où le mélange avec l'ancien toit est retiré du bord
export function detourer(src, couvre, alpha, W, H, actif, fin = false) {
  const N = W * H, fond = new Uint8ClampedArray(src), R = Math.max(5, Math.round(Math.max(W, H) * 0.006)), plein = (i) => couvre[i] > 0.5;
  const contour = [];
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) { const i = y * W + x; if (plein(i) && !(plein(i - 1) && plein(i + 1) && plein(i - W) && plein(i + W)) && actif(i)) contour.push(i); }
  if (!contour.length) return { alpha, fond };
  // sens « vers le dehors » : pente du masque sur une petite fenêtre
  const voisin = fin ? 3 : 6, num = new Int32Array(N).fill(-1), nx = new Float32Array(contour.length), ny = new Float32Array(contour.length);
  contour.forEach((i, k) => {
    num[i] = k; const x = i % W, y = (i / W) | 0; let gx = 0, gy = 0;
    for (let b = -voisin; b <= voisin; b++) for (let a = -voisin; a <= voisin; a++) { if (a * a + b * b > voisin * voisin + 4) continue; const u = x + a, v = y + b; if (u >= 0 && v >= 0 && u < W && v < H && !plein(v * W + u)) { gx += a; gy += b; } }
    const g = Math.hypot(gx, gy); if (g > (fin ? 6 : 30)) { nx[k] = gx / g; ny[k] = gy / g; }
  });
  // couleur moyenne à la distance t du contour, le long du bord
  const lire = (x, y, a, b, t, demi) => {
    const s = [0, 0, 0]; let n = 0;
    for (let k = -demi; k <= demi; k++) { const u = Math.round(x + a * t - b * k), v = Math.round(y + b * t + a * k); if (u < 0 || v < 0 || u >= W || v >= H) continue; const o = (v * W + u) * 4; s[0] += src[o]; s[1] += src[o + 1]; s[2] += src[o + 2]; n++; }
    return n ? s.map((v) => v / n) : null;
  };
  // position du vrai bord le long de la normale, et couleur de derrière
  const pos = new Float32Array(contour.length).fill(NaN), derriere = new Array(contour.length);
  contour.forEach((i, k) => {
    const a = nx[k], b = ny[k]; if (!a && !b) return; const x = i % W, y = (i / W) | 0;
    const F = [0, 0, 0]; let n = 0; for (let t = 4; t <= 8; t++) { const u = Math.round(x - a * t), v = Math.round(y - b * t); if (u < 0 || v < 0 || u >= W || v >= H || !plein(v * W + u)) continue; const c = lire(x, y, a, b, -t, 4); if (c) { for (let q = 0; q < 3; q++) F[q] += c[q]; n++; } }
    if (n < 3) return; for (let q = 0; q < 3; q++) F[q] /= n;
    // derrière : le plus près possible du toit, une fois la couleur stable. Le bord de l'ancienne tuile est souvent plus
    // clair (lumière rasante, flou) : on ne s'y arrête pas si la suite montre que c'était un mélange tuile / fond
    const c = []; for (let t = 2; t <= 2 * R + 2; t++) { const v = lire(x, y, a, b, t, 2); if (!v) break; c.push(v); }
    const tF = teinte(F), kt = c.map((v) => ecart(teinte(v), tF)), kMax = Math.max(...kt);
    const stables = []; for (let q = 0; q + 2 < c.length; q++) { const e = ecart(c[q], F); if (e > 48 && e > 0.85 * ecart(c[q + 2], F) && ecart(c[q], c[q + 2]) < 0.35 * e) stables.push(q); }
    if (!stables.length) return;
    let choix = stables[0]; if (choix > R) return;
    if (kMax > 0.08 && kt[choix] < 0.85 * kMax) { const q = stables.find((z) => kt[z] >= 0.85 * kMax); if (q !== undefined && c.slice(0, q).every((p) => doser(p, c[q], F).erreur < 0.13)) choix = q; }
    const B = c[choix], rB = choix + 2, net = kt[choix] > 0.08, D = F.map((v, q) => v - B[q]), l2 = D[0] ** 2 + D[1] ** 2 + D[2] ** 2;
    const part = (t) => { const c = lire(x, y, a, b, t, 1); if (net) return 1 - doser(c, B, F).part; let s = 0; for (let q = 0; q < 3; q++) s += (c[q] - B[q]) * D[q]; return s / l2; };
    let t = rB, avant = part(t); if (avant > SEUIL) return;
    for (; t > -DEDANS; t -= PAS) { const p = part(t - PAS); if (p >= SEUIL) { pos[k] = t - PAS * (SEUIL - avant) / Math.max(1e-3, p - avant); break; } avant = p; }
    if (!Number.isNaN(pos[k])) derriere[k] = { B, F, net };
  });
  // alignement : médiane des bords voisins, mesurés le long de la même normale
  const net = new Float32Array(contour.length).fill(NaN), dernier = fin ? 5 : Math.max(8, 2 * R - 4), aligne = fin ? 0.94 : 0.9;
  contour.forEach((i, k) => {
    if (!nx[k] && !ny[k]) return; const x = i % W, y = (i / W) | 0, l = []; let tous = 0;
    for (let b = -dernier; b <= dernier; b++) for (let a = -dernier; a <= dernier; a++) { const u = x + a, v = y + b; if (u < 0 || v < 0 || u >= W || v >= H) continue; const q = num[v * W + u]; if (q < 0 || nx[q] * nx[k] + ny[q] * ny[k] < aligne) continue; tous++; if (!Number.isNaN(pos[q])) l.push((a + nx[q] * pos[q]) * nx[k] + (b + ny[q] * pos[q]) * ny[k]); }
    if (l.length < 4 || l.length < 0.3 * tous) return; l.sort((p, q) => p - q); const m = l[l.length >> 1], q1 = l[l.length >> 2], q3 = l[(3 * l.length) >> 2]; if (q3 - q1 < 3.5) net[k] = fin ? Math.max(-0.4, Math.min(1.5, m)) : m;
  });
  // coins et passages illisibles : on prolonge le bord voisin de même sens
  const lisible = Float32Array.from(net);
  contour.forEach((i, k) => {
    if (!Number.isNaN(net[k]) || (!nx[k] && !ny[k])) return; const x = i % W, y = (i / W) | 0; let m = NaN, dm = 1e9;
    for (let b = -dernier; b <= dernier; b++) for (let a = -dernier; a <= dernier; a++) { const u = x + a, v = y + b; if (u < 0 || v < 0 || u >= W || v >= H) continue; const q = num[v * W + u], d = a * a + b * b; if (q < 0 || d >= dm || Number.isNaN(lisible[q]) || nx[q] * nx[k] + ny[q] * ny[k] < (fin ? aligne : 0.85)) continue; const p = (a + nx[q] * lisible[q]) * nx[k] + (b + ny[q] * lisible[q]) * ny[k]; if (Math.abs(p) < R + 2) { m = p; dm = d; } }
    net[k] = m;
  });
  // chaque pixel de la bande suit le point du contour le plus proche
  const pres = new Int32Array(N).fill(-1), dist = new Float32Array(N).fill(1e9); let front = contour.slice();
  for (const i of contour) { pres[i] = i; dist[i] = 0; }
  for (let t = 0; t <= 2 * R + 4 && front.length; t++) {
    const suite = [];
    for (const i of front) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const x = i % W + a, y = ((i / W) | 0) + b; if ((!a && !b) || x < 1 || y < 1 || x > W - 2 || y > H - 2) continue;
      const j = y * W + x, p = pres[i], d = Math.hypot(x - p % W, y - ((p / W) | 0)); if (d < dist[j] - 0.01) { dist[j] = d; pres[j] = p; suite.push(j); }
    }
    front = suite;
  }
  const sortie = Float32Array.from(alpha);
  for (let i = 0; i < N; i++) {
    if (pres[i] < 0) continue; const k = num[pres[i]]; if (Number.isNaN(net[k])) continue;
    const x = i % W - pres[i] % W, y = ((i / W) | 0) - ((pres[i] / W) | 0), d = x * nx[k] + y * ny[k], a = Math.min(1, Math.max(0, (net[k] - d) / 1.4 + 0.5));
    if (dist[i] > 2 * R + 4 || (plein(i) && dist[i] > DEDANS + 1)) continue;
    // au coin du toit, le bord ne se prolonge pas au-delà de ses deux côtés
    sortie[i] = plein(i) ? a : Math.min(a, Math.max(0, (Math.max(0, net[k]) - dist[i]) / 1.4 + 0.8));
    if (d < net[k] - 2 || d > net[k] + (fin ? 2 : 5)) continue; const c = derriere[k] || proche(k); if (!c) continue;
    // sous le bord : couleur de derrière ; juste après : seulement là où il reste de la teinte de l'ancien toit
    const o = i * 4; if (d < net[k] + 0.3 || reste([src[o], src[o + 1], src[o + 2]], c, d - net[k])) for (let q = 0; q < 3; q++) fond[o + q] = c.B[q];
  }
  function reste(p, { B, F, net }, d) { if (net) { const m = doser(p, B, F); return m.tuile > 0.08 && m.part < 0.92 && m.erreur < 0.13; } if (d > 2) return false; let s = 0, l2 = 0; for (let q = 0; q < 3; q++) { const D = F[q] - B[q]; s += (p[q] - B[q]) * D; l2 += D * D; } return s > 0.3 * l2; }
  function proche(k) { const x = contour[k] % W, y = (contour[k] / W) | 0; let m = null, dm = 1e9; for (let b = -dernier; b <= dernier; b++) for (let a = -dernier; a <= dernier; a++) { const u = x + a, v = y + b; if (u < 0 || v < 0 || u >= W || v >= H) continue; const q = num[v * W + u]; if (q >= 0 && derriere[q] && a * a + b * b < dm) { dm = a * a + b * b; m = derriere[q]; } } derriere[k] = m; return m; }
  return { alpha: sortie, fond };
}

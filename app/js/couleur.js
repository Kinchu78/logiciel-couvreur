// Tri fin tuile / pas tuile, pixel par pixel : la carte « toit » apprise (256 × 256) dit à peu près où est le toit ; les
// couleurs de cette photo-là disent exactement où il s'arrête (gouttière, façade, joue de lucarne, souche, ciel).

export const NL = 26, NC = 32, casier = (L, a, b) => (Math.min(NL - 1, Math.max(0, L / 4 | 0)) * NC + Math.min(NC - 1, Math.max(0, (a + 64) / 4 | 0))) * NC + Math.min(NC - 1, Math.max(0, (b + 64) / 4 | 0));

export function lisser(h) { // [1 2 1] sur chaque axe
  let s = h;
  for (const [pas, n] of [[1, NC], [NC, NC], [NC * NC, NL]]) {
    const d = new Float32Array(s.length);
    for (let i = 0; i < s.length; i++) { const k = (i / pas | 0) % n; d[i] = (2 * s[i] + (k > 0 ? s[i - pas] : s[i]) + (k < n - 1 ? s[i + pas] : s[i])) / 4; }
    s = d;
  }
  return s;
}

// Rend { S, surete } : S > 0 = tuile (environ -6 à 6) ; surete = part des endroits sûrs de la carte bien retrouvés par la
// couleur seule (faible pour une maison en briques couverte de tuiles rouges)
export function trierTuiles({ lab, carte, W, H, cadre }) {
  const N = W * H, [x0, y0, x1, y1] = cadre, S = new Float32Array(N).fill(-6), q = new Uint16Array(N), e = 2e-5;
  const r = Math.max(1, Math.round(Math.max(W, H) * 0.0018)), l = x1 - x0, h = y1 - y0;
  for (let y = y0; y < y1; y++) for (let i = y * W + x0, f = y * W + x1; i < f; i++) q[i] = casier(lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]);
  let R = null;
  for (let t = 0; t < 3; t++) {
    const F = new Float32Array(NL * NC * NC), B = new Float32Array(NL * NC * NC); let nf = 0, nb = 0;
    for (let y = y0; y < y1; y++) for (let i = y * W + x0, f = y * W + x1; i < f; i++) {
      const p = carte[i];
      if (t ? S[i] > 1 && p > 0.6 : p > 0.85) { F[q[i]]++; nf++; } else if (p < 0.25 || (t && S[i] < -0.5)) { B[q[i]]++; nb++; }
    }
    if (nf < 200 || nb < 200) return { S, surete: 0 };
    const f = lisser(F), b = lisser(B); R = new Float32Array(f.length);
    for (let k = 0; k < R.length; k++) R[k] = Math.max(-4, Math.min(4, Math.log((f[k] / nf + e) / (b[k] / nb + e))));
    // moyenne du voisinage (image intégrale), plus un peu de la carte
    const I = new Float64Array((l + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < l; x++) { s += R[q[(y + y0) * W + x + x0]]; I[(y + 1) * (l + 1) + x + 1] = I[y * (l + 1) + x + 1] + s; } }
    for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) {
      const a = Math.max(0, x - r), c = Math.min(l, x + r + 1), u = Math.max(0, y - r), v = Math.min(h, y + r + 1), i = (y + y0) * W + x + x0, p = Math.min(0.98, Math.max(0.02, carte[i]));
      S[i] = (I[v * (l + 1) + c] - I[u * (l + 1) + c] - I[v * (l + 1) + a] + I[u * (l + 1) + a]) / ((c - a) * (v - u)) + 0.35 * Math.log(p / (1 - p));
    }
  }
  let bon = 0, n = 0, bonB = 0, nB = 0;
  for (let y = y0; y < y1; y += 2) for (let i = y * W + x0, f = y * W + x1; i < f; i += 2) {
    const s = S[i] - 0.35 * Math.log(Math.min(0.98, Math.max(0.02, carte[i])) / (1 - Math.min(0.98, Math.max(0.02, carte[i]))));
    if (carte[i] > 0.85) { n++; if (s > 0) bon++; } else if (carte[i] < 0.15) { nB++; if (s < 0) bonB++; }
  }
  return { S, surete: Math.min(bon / (n || 1), bonB / (nB || 1)) };
}

// Ce qui reste d'un masque (L >= 0) quand on retire tout ce qui est plus étroit que 2 m + 1
function ouvrir(L, W, H, m) {
  // distance (en pixels, par ligne puis par colonne) au dernier pixel de valeur v ; au bord de la photo, rien à signaler
  const passe = (P, v) => {
    for (const [n, l, pas, saut] of [[H, W, 1, W], [W, H, W, 1]]) {
      const o = P.slice();
      for (let a = 0; a < n; a++) for (const sens of [1, -1]) {
        let d = m + 1;
        for (let b = 0; b < l; b++) { const i = a * saut + (sens > 0 ? b : l - 1 - b) * pas; if (P[i] === v) d = 0; else if (++d <= m) o[i] = v; }
      }
      P = o;
    }
    return P;
  };
  const P = new Uint8Array(W * H); for (let i = 0; i < P.length; i++) P[i] = L[i] >= 0 ? 1 : 0;
  return passe(passe(P, 0), 1);
}

// Bords des faces remis à leur place d'après ce tri : ce qui dépasse sur la gouttière, la façade ou une joue est rendu à
// la photo ; les tuiles oubliées contre une face (petit toit de lucarne, tour de fenêtre, rive) sont recouvertes.
// tuile(k), ombre(k) : fonctions (i) → vrai si le pixel a la couleur des tuiles de la face k, en plein jour ou à l'ombre
export function ajusterCouleur({ W, H, masques, tri, carte, exclu, ciel, panneaux, tuile, ombre, liteaux }) {
  if (tri.surete < 0.8) return;
  const N = W * H, T = Math.max(W, H), { S } = tri, L = new Int16Array(N).fill(-1);
  masques.forEach((m, k) => { for (let i = 0; i < N; i++) if (m.masque[i]) L[i] = k; });
  const voisins = [-1, 1, -W, W], bord = (i) => { const x = i % W; return x === 0 || x === W - 1 || i < W || i >= N - W; };
  // 1. ce qui dépasse, depuis le bord
  const sombres = masques.map((m, k) => ombre(k)), claires = masques.map((m, k) => tuile(k));
  let front = [];
  const sort = (i) => L[i] >= 0 && !(liteaux && liteaux[i]) && S[i] < 0.4 && (S[i] < -1.5 || !sombres[L[i]](i));
  const rogner = () => {
    front = [];
    for (let i = 0; i < N; i++) if (!bord(i) && sort(i) && voisins.some((v) => L[i + v] < 0)) front.push(i);
    for (let t = 0; t < T * 0.07 && front.length; t++) {
      const suite = [];
      for (const i of front) { if (L[i] < 0) continue; L[i] = -1; for (const v of voisins) if (!bord(i + v) && sort(i + v)) suite.push(i + v); }
      front = suite;
    }
  };
  // bande mince au bord, qui ne tient au toit que par un bout ou par la gouttière : ombre ou planche, sauf si la couleur est franche
  const vu = new Uint8Array(N);
  const bandes = () => {
    const m = Math.max(2, Math.round(T * 0.005)), M = L.slice(); let ote = false;
    for (let i = 0; i < N; i++) if (S[i] < 0.2) M[i] = -1;
    const coeur = ouvrir(M, W, H, m);
    vu.fill(0);
    for (let s = 0; s < N; s++) {
      if (M[s] < 0 || coeur[s] || vu[s]) continue;
      const pile = [s], z = []; vu[s] = 1; let toit = 0, dehors = 0, somme = 0;
      while (pile.length) { const i = pile.pop(); z.push(i); somme += S[i]; if (bord(i)) continue; for (const v of voisins) { const j = i + v; if (L[j] < 0) dehors++; if (M[j] < 0) continue; if (coeur[j]) toit++; else if (!vu[j]) { vu[j] = 1; pile.push(j); } } }
      if (z.length > 8 * m * m && toit < 0.04 * z.length && dehors > 0.06 * z.length && somme < 2.2 * z.length) { ote = true; for (const i of z) L[i] = -1; }
    }
    return ote;
  };
  rogner(); if (bandes()) rogner();
  // 2. tuiles oubliées, de proche en proche
  const plus = new Int16Array(N).fill(-1), libre = (i, k) => L[i] < 0 && plus[i] < 0 && claires[k](i) && !ciel[i] && !panneaux[i] && (exclu[i] || carte[i] < 0.3 ? S[i] > 1.5 : S[i] > 0.8);
  front = [];
  for (let i = 0; i < N; i++) if (L[i] >= 0 && !bord(i)) for (const v of voisins) if (!bord(i + v) && libre(i + v, L[i])) { plus[i + v] = L[i]; front.push(i + v); }
  for (let t = 0; t < T * 0.15 && front.length; t++) {
    const suite = [];
    for (const i of front) for (const v of voisins) if (!bord(i + v) && libre(i + v, plus[i])) { plus[i + v] = plus[i]; suite.push(i + v); }
    front = suite;
  }
  // un ajout qui touche surtout le ciel, ou qui a du ciel des deux côtés, est une souche ou un arbre, pas un bout de toit ;
  // d'abord les ajouts que la carte confirme ; là où elle doute (vitre sombre, haut d'une fenêtre), il faut que le toit entoure l'ajout, y compris par-dessus
  const jeu = Math.max(2, Math.round(T * 0.004));
  for (const [dedans, sures] of [[0, true], [1, true], [0, false], [1, false]]) {
    vu.fill(0);
    for (let s = 0; s < N; s++) {
      if (plus[s] < 0 || vu[s] || L[s] >= 0 || (exclu[s] ? 1 : 0) !== dedans) continue;
      const pile = [s], z = [], rangs = new Map(); vu[s] = 1; let toit = 0, air = 0, libres = 0, reste = 0, haut = 0, bas = 0, gauche = 0, droite = 0, xa = W, xb = 0;
      while (pile.length) {
        const i = pile.pop(), x = i % W, y = (i / W) | 0, g = rangs.get(y); z.push(i); xa = Math.min(xa, x); xb = Math.max(xb, x);
        if (!g) rangs.set(y, [x, x]); else { g[0] = Math.min(g[0], x); g[1] = Math.max(g[1], x); }
        for (const v of voisins) {
          const j = i + v;
          if (L[j] >= 0) { toit++; if (v === -W) haut++; else if (v === W) bas++; else if (v < 0) gauche++; else droite++; } else if (plus[j] >= 0 && (exclu[j] ? 1 : 0) === dedans) { if (!vu[j]) { vu[j] = 1; pile.push(j); } } else if (ciel[j]) air++; else { const l = i + v * jeu; if (l >= 0 && l < N && (L[l] >= 0 || S[l] < 0)) { if (L[l] >= 0) toit++; else reste++; } }
        }
      }
      for (const [y, [a, b]] of rangs) if (ciel[y * W + Math.max(0, a - jeu)] && ciel[y * W + Math.min(W - 1, b + jeu)]) libres++;
      let sur = 0, teinte = 0; for (const i of z) { sur += carte[i]; teinte += S[i]; }
      const sure = sur > 0.6 * z.length;
      if (sure !== sures || z.length <= 4 || air > toit || toit <= 0.08 * reste || libres >= 0.35 * rangs.size) continue;
      // rangs restés sous une fenêtre de lucarne : bande mince, de la couleur des tuiles, tenue par le toit à ses deux bouts
      const l = xb - xa + 1, pont = gauche > 2 && droite > 2 && bas < 0.5 * l && l > 0.04 * T && z.length < 0.15 * l * l && teinte > 1.6 * z.length;
      if (sure || pont || (haut > 0.3 * bas && toit > (teinte > 2.4 * z.length ? 0.45 : 1) * (reste + air))) for (const i of z) L[i] = plus[i];
    }
  }
  if (bandes()) rogner();
  // 3. miettes et petits trous
  const seuil = N * 0.0002; vu.fill(0);
  for (let s = 0; s < N; s++) {
    if (vu[s]) continue;
    const plein = L[s] >= 0, pile = [s], z = []; vu[s] = 1; let k = -1, ouvert = false;
    while (pile.length) { const i = pile.pop(); if (z.length < seuil + 2) z.push(i); if (bord(i)) { ouvert = true; continue; } for (const v of voisins) { const j = i + v; if ((L[j] >= 0) === plein) { if (!vu[j]) { vu[j] = 1; pile.push(j); } } else if (!plein) k = L[j]; } }
    if (ouvert || z.length > seuil) continue;
    for (const i of z) if (!panneaux[i]) L[i] = plein ? -1 : k;
  }
  masques.forEach((m, k) => { let a = 0; for (let i = 0; i < N; i++) { m.masque[i] = L[i] === k ? 1 : 0; a += m.masque[i]; } m.aire = a; });
}

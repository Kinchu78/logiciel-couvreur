// Égout : le bas d'un versant est une droite parallèle aux rangs, juste au-dessus de la gouttière. Une fois les faces
// triées par la couleur, leur bord bas reste dentelé, ou déborde sur une gouttière qui a presque la teinte des tuiles.
// On compare donc, le long du versant, les couleurs prises franchement dans les tuiles et celles prises plus bas, puis on
// cherche la ligne la plus droite possible qui les sépare (avec un décroché si le toit en a un).
import { NL, NC, casier, lisser } from './couleur.js';

// Faîtage : le haut d'un versant est aussi une droite parallèle aux rangs. Ce qui dépasse au-dessus sur une petite
// largeur (souche, arbre derrière la maison, antenne) n'est pas du toit. Modifie les masques.
export function finirFaitage({ W, H, masques, reperes, ciel }) {
  masques.forEach((m, k) => {
    const q = reperes[k]; if (!q || !q.coins) return;
    const g = q.versPhoto(q.x0, q.y0), d = q.versPhoto(q.x1, q.y0); if (!g || !d) return;
    const nb = Math.max(20, Math.min(400, Math.round(Math.hypot(d[0] - g[0], d[1] - g[1]) / 3))), pas = (q.x1 - q.x0) / nb, haut = new Float32Array(nb).fill(NaN), num = new Int32Array(W * H).fill(-1), V = new Float32Array(W * H);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (!m.masque[i]) continue; const c = q.sur(x + 0.5, y + 0.5); if (!c) continue; const b = Math.floor((c[0] - q.x0) / pas); if (b < 0 || b >= nb) continue; num[i] = b; V[i] = c[1]; if (!(haut[b] <= c[1])) haut[b] = c[1]; }
    // droite commune au plus grand nombre de colonnes, avec une légère pente possible
    const cols = [...haut.keys()].filter((b) => !Number.isNaN(haut[b])), tol = 0.012 * q.R; let best = null; if (cols.length < 20) return;
    for (const a of cols) for (let p = -4; p <= 4; p++) { const pente = p * 0.01 * q.R / nb; let n = 0; for (const b of cols) if (Math.abs(haut[b] - haut[a] - pente * (b - a)) < tol) n++; if (!best || n > best.n + (p ? 0.03 * nb : 0)) best = { n, a, pente }; }
    if (best.n < 0.3 * cols.length) return;
    const droite = (b) => haut[best.a] + best.pente * (b - best.a) - 1.6 * tol;
    // morceaux qui dépassent au-dessus : étroits sur la photo, on les rend ; larges, c'est un toit plus haut à côté
    const long = Math.hypot(d[0] - g[0], d[1] - g[1]), dessus = (i) => num[i] >= 0 && m.masque[i] && V[i] < droite(num[i]) + 0.8 * tol, vu = new Uint8Array(W * H); let n = 0;
    for (let s = 0; s < W * H; s++) {
      if (vu[s] || !dessus(s)) continue; const pile = [s], z = []; vu[s] = 1; let xa = W, xb = 0, fond = 0;
      while (pile.length) { const i = pile.pop(), x = i % W; z.push(i); xa = Math.min(xa, x); xb = Math.max(xb, x); fond = Math.max(fond, droite(num[i]) - V[i]); for (const j of [i - 1, i + 1, i - W, i + W]) if (!vu[j] && dessus(j)) { vu[j] = 1; pile.push(j); } }
      if (fond > 0 && xb - xa < 0.13 * long) { for (const i of z) m.masque[i] = 0; n += z.length; }
    }
    m.aire -= n;
  });
}

// Chantier : un mur crème sous la gouttière a presque la couleur des liteaux, et le versant descend parfois dessus. Mais un
// enduit est lisse, alors que rangs et liteaux font des traits à chaque hauteur. On remonte jusqu'au premier rang.
export function rognerMur({ W, H, masques, reperes, lum, lab }) {
  masques.forEach((m, k) => {
    const q = reperes[k]; if (!q || !q.coins) return;
    const nb = 120, bas = q.y1 + 0.1 * q.R, dv = 0.5 * q.R / nb, haut = bas - 0.5 * q.R, traits = Array.from({ length: nb }, () => []), teintes = traits.map(() => []);
    const rang = (i) => { const c = q.sur((i % W) + 0.5, ((i / W) | 0) + 0.5); return c ? Math.floor((c[1] - haut) / dv) : -1; };
    for (let i = W; i < W * (H - 1); i += 3) if (m.masque[i]) { const j = rang(i); if (!(j >= 0 && j < nb)) continue; teintes[j].push(lab[i * 3 + 2] > 5 ? Math.atan2(lab[i * 3 + 2], lab[i * 3 + 1]) : 0); traits[j].push(Math.max(Math.abs(lum[i + W] - lum[i - W]), i > 2 * W && i < W * (H - 2) ? Math.abs(lum[i + 2 * W] - lum[i]) : 0)); }
    const force = traits.map((t) => { if (t.length < 25) return NaN; t.sort((a, b) => a - b); return t[Math.floor(t.length * 0.6)]; });
    const ref = force.slice(0, nb >> 1).filter((v) => !Number.isNaN(v)).sort((a, b) => a - b), net = 0.45 * ref[ref.length >> 1]; if (!(net > 2)) return;
    // crème ou jaune pâle, comme le bois : des tuiles rouges ou de l'ardoise un peu floues ne sont pas un mur
    const creme = teintes.map((t) => { t.sort((a, b) => a - b); const v = t[t.length >> 1]; return v > 1.08 && v < 2; });
    // une bande lisse d'un bout à l'autre du versant, dans sa moitié basse : l'enduit. Juste au-dessus, la gouttière et son ombre
    let coupe = -1;
    for (let j = nb * 0.4 | 0, suite = 0; j < nb; j++) { if (Number.isNaN(force[j])) continue; suite = force[j] < net && creme[j] ? suite + 1 : 0; if (suite === 6) { coupe = j; break; } }
    if (coupe >= 0) { while (coupe > 0 && force[coupe - 1] < net && creme[coupe - 1]) coupe--; for (let t = 0; t < 8 && force[coupe - 1] < 1.5 * net; t++) coupe--; }
    if (globalThis.DEBUG_AFFINAGE) console.error('mur', k, 'coupe', coupe, 'net', net.toFixed(1), force.map((v) => (Number.isNaN(v) ? '-' : v.toFixed(0))).join(' '));
    if (coupe < 0) return;
    let n = 0; for (let i = 0; i < W * H; i++) if (m.masque[i] && rang(i) >= coupe) { m.masque[i] = 0; n++; }
    m.aire -= n;
  });
}

// Modifie les masques. Rend, par versant, les morceaux de ligne trouvés [{ u0, u1, v }]
export function finirEgout({ W, H, masques, reperes, lab, exclu, murs, ciel }) {
  const N = W * H, G = Math.max(W, H), B = Math.max(6, Math.round(G * 0.014)), qui = new Int8Array(N).fill(-1);
  masques.forEach(({ masque }, k) => { for (let i = 0; i < N; i++) if (masque[i]) qui[i] = k; });
  return masques.map((m, k) => {
    const q = reperes[k]; if (!q || !q.coins) return [];
    // colonnes d'environ 3 pixels de large au bas du versant, chacune suivie vers le bas dans le plan du toit
    const g = q.versPhoto(q.x0, q.y1), d = q.versPhoto(q.x1, q.y1); if (!g || !d) return [];
    const nb = Math.max(12, Math.min(500, Math.round(Math.hypot(d[0] - g[0], d[1] - g[1]) / 3))), pas = (q.x1 - q.x0) / nb;
    const fin = new Float32Array(nb).fill(NaN), saut = new Float32Array(nb).fill(NaN);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x; if (qui[i] !== k || qui[i + W] === k) continue;
      const c = q.sur(x + 0.5, y + 1); if (!c) continue; const b = Math.floor((c[0] - q.x0) / pas); if (b >= 0 && b < nb && !(fin[b] >= c[1])) fin[b] = c[1];
    }
    // bande étroite sous le vrai bord, séparée par un trait (gouttière, planche de rive) : on repart d'au-dessus
    for (let b = 0; b < nb; b++) {
      if (Number.isNaN(fin[b])) continue; const u = q.x0 + (b + 0.5) * pas, de = 0.004 * q.R; let v = fin[b] - de, bande = 0, trou = 0;
      const dans = (t) => { const o = q.versPhoto(u, t); if (!o) return false; const x = Math.floor(o[0]), y = Math.floor(o[1]); return x >= 0 && y >= 0 && x < W && y < H && qui[y * W + x] === k; };
      while (bande < 0.14 && dans(v)) { v -= de; bande += 0.004; } if (bande >= 0.14) continue;
      while (trou < 0.05 && !dans(v)) { v -= de; trou += 0.004; } if (trou >= 0.05) continue;
      let suite = 0; for (let t = v; suite < 0.1 && dans(t); t -= de) suite += 0.004; if (suite >= 0.1) saut[b] = v + de;
    }
    // … si c'est le cas sur une bonne longueur
    for (let b = 0; b < nb; b++) if (!Number.isNaN(saut[b])) { let c = b; while (c < nb && !Number.isNaN(saut[c])) c++; if (c - b > 0.06 * nb) for (let e = b; e < c; e++) fin[e] = saut[e]; b = c; }
    // un pixel vers le bas, en unités du versant ; bord bas « libre » : dessous, ni un autre versant, ni un objet, ni la fin de la photo
    const px = new Float32Array(nb), libre = new Uint8Array(nb); let n = 0;
    for (let b = 0; b < nb; b++) {
      if (Number.isNaN(fin[b])) continue; const u = q.x0 + (b + 0.5) * pas, a = q.versPhoto(u, fin[b]), c = q.versPhoto(u, fin[b] + 0.02 * q.R); if (!a || !c) continue;
      px[b] = 0.02 * q.R / Math.max(0.2, Math.hypot(c[0] - a[0], c[1] - a[1]));
      const o = q.versPhoto(u, fin[b] + 4 * px[b]), x = o ? Math.round(o[0]) : -1, y = o ? Math.round(o[1]) : -1; if (x < 3 || y < 3 || x > W - 4 || y > H - 4) continue;
      const i = y * W + x; if ((qui[i] >= 0 && qui[i] !== k) || (exclu[i] && !murs[i]) || ciel[i]) continue;
      libre[b] = 1; n++;
    }
    // un bord en biais dans le plan du toit est une rive ou une noue, pas un égout
    const e = Math.max(4, Math.round(nb * 0.03)), biais = [];
    for (let b = 0; b < nb; b++) { const l = []; for (let c = Math.max(0, b - 2 * e); c + e < Math.min(nb, b + 2 * e); c++) if (libre[c] && libre[c + e]) l.push((fin[c + e] - fin[c]) / (e * pas)); if (l.length < e) continue; l.sort((p, q) => p - q); if (Math.abs(l[l.length >> 1]) > 0.13 && l[l.length >> 2] * l[(3 * l.length) >> 2] > 0) biais.push(b); }
    for (const b of biais) { libre[b] = 0; n--; }
    if (n < 10) return [];
    const ps = [...px].filter((v) => v > 0).sort((a, b) => a - b), dv = ps[ps.length >> 1] * 0.7;
    // le bas du versant seulement : un bord qui s'arrête bien plus haut est un dessus de fenêtre ou de cheminée
    const fs = [...fin].filter((v, b) => libre[b]).sort((a, b) => a - b), bas = fs[Math.floor(fs.length * 0.9)];
    for (let b = 0; b < nb; b++) if (libre[b] && fin[b] < bas - 0.3 * q.R) libre[b] = 0;
    const v0 = Math.min(...[...fin].filter((v, b) => libre[b])) - B * dv * 1.5, v1 = bas + B * dv * 2.2, nv = Math.round((v1 - v0) / dv); if (nv < 4 || nv > 900) return [];
    // pixel de chaque colonne et de chaque hauteur
    const P = new Int32Array(nb * nv).fill(-1);
    for (let b = 0; b < nb; b++) if (libre[b]) for (let j = 0; j < nv; j++) { const o = q.versPhoto(q.x0 + (b + 0.5) * pas, v0 + (j + 0.5) * dv); if (!o) continue; const x = Math.floor(o[0]), y = Math.floor(o[1]); if (x >= 0 && y >= 0 && x < W && y < H) P[b * nv + j] = y * W + x; }
    const Q = (i) => casier(lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]);
    let ligne = Int32Array.from(fin, (v) => Math.round((v - v0) / dv)); const depart = ligne.slice(), portee = B / 0.7, large = Math.max(20, Math.round(nb * 0.25));
    for (let tour = 0; tour < 2; tour++) {
      const w = new Float32Array(nb * nv);
      for (let c = 0; c < nb; c += large) {
        // couleurs du voisinage : tuiles nettement au-dessus de la ligne, le reste nettement au-dessous
        const F = new Float32Array(NL * NC * NC), D = new Float32Array(NL * NC * NC); let nf = 0, nd = 0; const marge = tour ? 3 : portee * 0.75;
        for (let b = Math.max(0, c - large); b < Math.min(nb, c + 2 * large); b++) if (libre[b]) for (let j = 0; j < nv; j++) { const i = P[b * nv + j]; if (i < 0) continue; const e = j - ligne[b]; if (e < -marge && e > -marge - 3 * portee) { if (qui[i] === k) { F[Q(i)]++; nf++; } } else if (e > (tour ? 2 : 1) && e < 1.6 * portee && !(exclu[i] && !murs[i])) { D[Q(i)]++; nd++; } }
        if (nf < 60 || nd < 60) continue; const f = lisser(F), h = lisser(D);
        for (let b = c; b < Math.min(nb, c + large); b++) if (libre[b]) for (let j = 0; j < nv; j++) { const i = P[b * nv + j]; if (i < 0) continue; const z = Q(i); w[b * nv + j] = Math.max(-2, Math.min(2, Math.log((f[z] / nf + 3e-4) / (h[z] / nd + 3e-4)))); }
      }
      // note d'une ligne à la hauteur j : tuiles au-dessus, autre chose au-dessous ; puis chemin le plus droit (Viterbi)
      const S = new Float32Array(nb * (nv + 1)).fill(0), de = new Int16Array(nb * (nv + 1)); let av = new Float32Array(nv + 1);
      for (let b = 0; b < nb; b++) {
        const o = b * (nv + 1);
        if (libre[b]) {
          let s = 0; const lo = Math.max(0, depart[b] - Math.round(portee)), hi = Math.min(nv, depart[b] + Math.round(portee));
          for (let j = 0; j <= nv; j++) { S[o + j] = j < lo || j > hi ? -1e3 : s; if (j >= lo && j < hi) s += w[b * nv + j]; }
          for (let j = lo; j <= hi; j++) { const i = P[b * nv + Math.max(0, j - 2)], l = P[b * nv + Math.min(nv - 1, j + 1)]; if (i >= 0 && l >= 0) S[o + j] += Math.min(30, Math.hypot(lab[i * 3] - lab[l * 3], lab[i * 3 + 1] - lab[l * 3 + 1], lab[i * 3 + 2] - lab[l * 3 + 2])) * 0.05; }
        }
        let m0 = 0; for (let j = 1; j <= nv; j++) if (av[j] > av[m0]) m0 = j;
        const ap = new Float32Array(nv + 1);
        for (let j = 0; j <= nv; j++) {
          let v = av[j], z = j; if (j > 0 && av[j - 1] - 3 > v) { v = av[j - 1] - 3; z = j - 1; } if (j < nv && av[j + 1] - 3 > v) { v = av[j + 1] - 3; z = j + 1; } if (av[m0] - 60 > v) { v = av[m0] - 60; z = m0; }
          de[o + j] = z; ap[j] = v + S[o + j];
        }
        av = ap;
      }
      let j = 0; for (let z = 1; z <= nv; z++) if (av[z] > av[j]) j = z;
      ligne = ligne.slice(); for (let b = nb - 1; b >= 0; b--) { ligne[b] = j; j = de[b * (nv + 1) + j]; }
    }
    // ce qui dépasse est rendu à la photo, ce qui manque est recouvert
    const t = (b) => v0 + ligne[b] * dv, r = B * 1.3;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x; if (qui[i] >= 0 && qui[i] !== k) continue;
      const c = q.sur(x + 0.5, y + 0.5); if (!c) continue; const b = Math.floor((c[0] - q.x0) / pas); if (b < 0 || b >= nb || !libre[b]) continue;
      if (c[1] > t(b)) { if (qui[i] === k && c[1] < fin[b] + (Number.isNaN(saut[b]) ? 2 * px[b] : 0.2 * q.R)) { qui[i] = -1; m.masque[i] = 0; m.aire--; } } else if (qui[i] < 0 && c[1] > fin[b] - 2 * px[b] && c[1] > t(b) - r * px[b] && !(exclu[i] && !murs[i]) && !ciel[i]) { qui[i] = k; m.masque[i] = 1; m.aire++; }
    }
    const out = []; for (let b = 0; b < nb; b++) if (libre[b]) { const l = out[out.length - 1]; if (l && Math.abs(l.v - t(b)) < 1.5 * dv && l.b1 >= b - 3) { l.b1 = b; l.u1 = q.x0 + (b + 1) * pas; } else out.push({ b1: b, u0: q.x0 + b * pas, u1: q.x0 + (b + 1) * pas, v: t(b) }); }
    return out;
  });
}

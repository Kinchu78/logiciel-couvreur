// Estimation des dimensions d'une face sans mètre : on compte les rangs et les colonnes des tuiles
// déjà en place sur la photo, puis on multiplie par la taille d'une tuile courante.
// Sert au rendu quand le couvreur n'a pas encore saisi ses mesures (les vraies mesures restent prioritaires).
import { homographie, affine, appliquer } from './geom.js';

// Repère de la face : u de 0 (gauche) à 1 (droite) le long de l'égout, v de 0 (égout) à 1 (faîtage)
export function repereFace(pan) {
  const c = pan.coins;
  return pan.forme === 'triangle'
    ? affine([[0.5, 1], [1, 0], [0, 0]], c)
    : homographie([[0, 1], [1, 1], [1, 0], [0, 0]], c);
}

// Autocorrélation moyenne de plusieurs séries (tendance de lumière retirée par moyenne glissante de rayon r)
function autocorrMoyenne(series, maxLag, r) {
  const ac = new Float64Array(maxLag + 1);
  let nb = 0;
  for (const s of series) {
    const n = s.length;
    if (n < Math.max(12, maxLag)) continue;
    const pre = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + s[i];
    const d = new Float64Array(n);
    let e = 0;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - r), b = Math.min(n, i + r + 1);
      d[i] = s[i] - (pre[b] - pre[a]) / (b - a);
      e += d[i] * d[i];
    }
    if (e < 1e-6) continue;
    const L = Math.min(maxLag, n - 4);
    for (let k = 0; k <= L; k++) {
      let v = 0;
      for (let i = 0; i + k < n; i++) v += d[i] * d[i + k];
      ac[k] += (v / (n - k)) * (n / e);
    }
    nb++;
  }
  if (!nb) return null;
  for (let k = 0; k <= maxLag; k++) ac[k] /= nb;
  return ac;
}

// Période : le premier pic assez fort (au moins 60 % du plus fort), pour ne pas prendre un multiple
function periode(ac, min = 3, seuil = 0.08) {
  if (!ac) return null;
  const pics = [];
  for (let k = Math.max(min, 2); k < ac.length - 1; k++) {
    if (ac[k] > ac[k - 1] && ac[k] >= ac[k + 1] && ac[k] > seuil) pics.push([k, ac[k]]);
  }
  if (!pics.length) return null;
  const vMax = Math.max(...pics.map((p) => p[1]));
  const [lag, force] = pics.find((p) => p[1] >= 0.6 * vMax);
  return { lag, force };
}

// Séries continues (sans trou) : val(a, b) pour a la série, b la position
function morceaux(val, nSeries, n, b0 = 0, b1 = n) {
  const out = [];
  for (let a = 0; a < nSeries; a++) {
    let cur = [];
    for (let b = b0; b < b1; b++) {
      const v = val(a, b);
      if (Number.isNaN(v)) { if (cur.length > 12) out.push(cur); cur = []; } else cur.push(v);
    }
    if (cur.length > 12) out.push(cur);
  }
  return out;
}

// Compte les périodes le long d'un axe de longueur N par fenêtres glissantes : la perspective
// rapproche les rangs du haut, la période change donc le long de la face. On intègre 1/période.
// val(a, b) : a = série (en travers), b = position le long de l'axe ; nSeries séries.
function compterAxe(val, nSeries, N) {
  const W = Math.max(24, Math.round(N * 0.2));
  const fen = [];
  for (let t = 0; ; t += N * 0.07) {
    const a = Math.round(t), b = Math.min(N, a + W);
    const p = periode(autocorrMoyenne(morceaux(val, nSeries, N, a, b), Math.floor(W / 2), Math.max(3, Math.round(W / 3))), 3, 0.06);
    fen.push({ c: (a + b) / 2, p });
    if (b >= N) break;
  }
  const ok = fen.filter((f) => f.p);
  if (ok.length < Math.max(2, Math.ceil(fen.length / 4))) return null;
  // la fréquence des rangs (1 / période) varie à peu près linéairement le long de la face (perspective) :
  // droite ajustée (pondérée par la netteté, les fenêtres aberrantes écartées), puis intégrée
  let garde = ok.map(() => true), a0 = 1 / ok[0].p.lag, a1 = 0;
  for (let it = 0; it < 3; it++) {
    let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
    ok.forEach((f, k) => {
      if (!garde[k]) return;
      const w = f.p.force, x = f.c, y = 1 / f.p.lag;
      sw += w; sx += w * x; sy += w * y; sxx += w * x * x; sxy += w * x * y;
    });
    const det = sw * sxx - sx * sx;
    if (sw <= 0) break;
    if (Math.abs(det) < 1e-9) { a0 = sy / sw; a1 = 0; } else { a1 = (sw * sxy - sx * sy) / det; a0 = (sy - a1 * sx) / sw; }
    const g2 = ok.map((f) => { const pr = a0 + a1 * f.c; return pr > 0 && Math.abs(1 / f.p.lag - pr) / pr < 0.25; });
    if (g2.filter(Boolean).length < 2) break;
    garde = g2;
  }
  const fMin = 1 / (W / 2), fMax = 1 / 2.5;
  let n = 0;
  const cumul = new Float64Array(N + 1);
  for (let x = 0; x < N; x++) { n += Math.min(fMax, Math.max(fMin, a0 + a1 * (x + 0.5))); cumul[x + 1] = n; }
  const gardes = ok.filter((f, k) => garde[k]);
  const force = gardes.reduce((s, f) => s + f.p.force, 0) / (gardes.length || 1);
  return { n, force, cumul, lagMoyen: N / n, fenetres: fen.length, fenetresOk: ok.length };
}

// photo : canvas ; pan : { forme, coins } ; masque : Uint8Array (facultatif)
export function compterTuiles(photo, pan, masque) {
  const W = photo.width, H = photo.height;
  const T = repereFace(pan);
  if (!T) return null;
  const d = photo.getContext('2d').getImageData(0, 0, W, H).data;
  const lum = (x, y) => {
    const xi = Math.min(W - 2, Math.max(0, x | 0)), yi = Math.min(H - 2, Math.max(0, y | 0));
    const fx = x - xi, fy = y - yi, i = yi * W + xi;
    const l = (j) => 0.299 * d[j * 4] + 0.587 * d[j * 4 + 1] + 0.114 * d[j * 4 + 2];
    return (l(i) * (1 - fx) + l(i + 1) * fx) * (1 - fy) + (l(i + W) * (1 - fx) + l(i + W + 1) * fx) * fy;
  };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const c = pan.coins;
  const longU = pan.forme === 'triangle' ? dist(c[1], c[2]) : Math.max(dist(c[2], c[3]), dist(c[0], c[1]));
  const longV = pan.forme === 'triangle' ? dist(c[0], [(c[1][0] + c[2][0]) / 2, (c[1][1] + c[2][1]) / 2]) : Math.max(dist(c[0], c[3]), dist(c[1], c[2]));
  const NU = Math.round(Math.min(500, Math.max(60, longU * 1.5))), NV = Math.round(Math.min(700, Math.max(60, longV * 1.5)));
  // grille d'échantillons dans le repère de la face (NaN hors de la face), ligne 0 = égout
  const g = new Float32Array(NU * NV).fill(NaN);
  for (let j = 0; j < NV; j++) {
    const v = (j + 0.5) / NV;
    for (let i = 0; i < NU; i++) {
      const u = (i + 0.5) / NU;
      if (pan.forme === 'triangle' && Math.abs(u - 0.5) > (1 - v) / 2) continue;
      const [x, y] = appliquer(T, u, v);
      if (x < 0 || y < 0 || x >= W - 1 || y >= H - 1) continue;
      if (masque && !masque[(y | 0) * W + (x | 0)]) continue;
      g[j * NU + i] = lum(x, y);
    }
  }
  // rangs : le long de v ; colonnes : le long de u, dans le bas de la face (35 %)
  const rangs = compterAxe((i, j) => g[j * NU + i], NU, NV);
  if (!rangs) return null;
  const jBas = Math.round(NV * 0.35);
  const cols = compterAxe((j, i) => g[j * NU + i], jBas, NU);
  // joints alignés (tuile à emboîtement) ou décalés d'un rang à l'autre (tuile plate) :
  // en bas de la face, sur environ 4 rangs, le profil moyen garde la période des colonnes si les joints
  // sont alignés, il la perd s'ils sont décalés
  let aligne = null;
  if (cols) {
    const hBande = Math.min(jBas, Math.max(8, Math.round(4 * rangs.cumul.findIndex((x) => x >= 1) || 4 * rangs.lagMoyen)));
    const lagU = Math.round(cols.lagMoyen);
    const largeurFen = Math.max(4 * lagU, 40);
    let sMoy = 0, sRang = 0;
    for (let i0 = 0; i0 + largeurFen <= NU; i0 += Math.round(largeurFen / 2)) {
      const prof = [];
      let complet = true;
      for (let i = i0; i < i0 + largeurFen; i++) {
        let s = 0, n = 0;
        for (let j = 0; j < hBande; j++) { const v = g[j * NU + i]; if (!Number.isNaN(v)) { s += v; n++; } }
        if (n < hBande * 0.6) { complet = false; break; }
        prof.push(s / n);
      }
      if (!complet) continue;
      const lignes = morceaux((j, i) => g[j * NU + i], hBande, NU, i0, i0 + largeurFen);
      const r = Math.max(3, Math.round(lagU * 1.2));
      const acM = autocorrMoyenne([prof], Math.min(largeurFen - 5, Math.round(lagU * 1.3)), r);
      const acR = autocorrMoyenne(lignes, Math.min(largeurFen - 5, Math.round(lagU * 1.3)), r);
      if (!acM || !acR) continue;
      const k0 = Math.max(2, Math.round(lagU * 0.85)), k1 = Math.min(acM.length - 1, Math.round(lagU * 1.15));
      let vm = -1, vr = -1;
      for (let k = k0; k <= k1; k++) { vm = Math.max(vm, acM[k]); vr = Math.max(vr, acR[k]); }
      sMoy += vm; sRang += Math.max(0.05, vr);
    }
    if (sRang > 0) aligne = sMoy > 0.5 * sRang;
  }
  return {
    rangs: rangs.n, forceRangs: rangs.force, cumulRangs: rangs.cumul, NV,
    colonnesBas: cols ? cols.n : null, forceColonnes: cols ? cols.force : null,
    pxRang: longV / rangs.n, pxColonne: cols ? longU / cols.n : null, longU, longV,
    aligne,
  };
}

// Position (v de 0 à 1) du bord du rang k, pour tracer les rangs comptés
export function vRang(n, k) {
  const c = n.cumulRangs, N = n.NV;
  for (let x = 1; x <= N; x++) if (c[x] >= k) {
    const f = (k - c[x - 1]) / (c[x] - c[x - 1] || 1);
    return (x - 1 + f) / N;
  }
  return 1;
}

// Dimensions estimées (m) à partir du comptage. Tuile en place inconnue : plate si joints décalés et
// beaucoup de rangs, sinon à emboîtement. Ce ne sont pas des mesures : elles servent seulement à poser
// la nouvelle tuile à une taille crédible sur la photo tant que le couvreur n'a pas mesuré.
export function estimerDimensions(photo, pan, masque) {
  const n = compterTuiles(photo, pan, masque);
  if (!n || n.rangs < 3) return null;
  // une tuile plate paraît bien plus large que haute (pureau ~ 9,5 cm pour 17 cm de large), une tuile
  // à emboîtement à peu près aussi large que haute ; sans colonnes nettes, on se fie au nombre de rangs
  const colonnesNettes = n.colonnesBas && n.forceColonnes >= 0.3;
  const plate = n.rangs > 18 && (colonnesNettes ? n.pxColonne / n.pxRang > 1.9 : n.rangs > 30);
  const pureau = plate ? 0.095 : 0.34, largeur = plate ? 0.17 : 0.22;
  const rampant = n.rangs * pureau;
  // colonnes introuvables ou peu nettes (fréquent sur la tuile plate) : rapport largeur / hauteur
  // apparente d'une tuile courant sur ce genre de photo
  let colonnes = n.colonnesBas;
  const rapportType = plate ? 2.4 : 1.3;
  if (!colonnes || n.forceColonnes < 0.15 || n.pxColonne / n.pxRang > 3 * rapportType || n.pxColonne / n.pxRang < rapportType / 3) {
    colonnes = n.longU / (n.pxRang * rapportType);
  }
  let largeurBas = colonnes * largeur;
  if (pan.forme === 'triangle') largeurBas = Math.max(largeurBas, 1);
  const c = pan.coins;
  const largeurHaut = pan.forme === 'trapeze'
    ? largeurBas * Math.min(0.95, Math.max(0.1, Math.hypot(c[0][0] - c[1][0], c[0][1] - c[1][1]) / Math.hypot(c[2][0] - c[3][0], c[2][1] - c[3][1]))) : null;
  if (rampant < 1.2 || rampant > 16 || largeurBas < 1 || largeurBas > 30) return null;
  const r = (x) => Math.round(x * 10) / 10;
  return { rampant: r(rampant), largeurBas: r(largeurBas), largeurHaut: largeurHaut ? r(largeurHaut) : null, ancienne: plate ? 'plate' : 'mecanique', colonnesUtilisees: colonnes, ...n };
}

// Échelle (mètres par unité) des versants redressés (versants.js). Dans le plan d'un versant, les tuiles en place ont
// partout la même taille : on cherche la taille d'unité pour laquelle les colonnes et les rangs d'une tuile courante
// (à emboîtement ou plate) retombent sur le dessin répété de la photo. Même sorte de tuile sur tout le toit ; chaque
// versant peut s'écarter de l'échelle commune, car la profondeur devinée d'un versant à l'autre n'est pas exacte.
// La pente devinée sur la photo est souvent fausse de 10 ou 20 degrés : le rampant est alors trop long (ou trop court)
// par rapport à la largeur, et les tuiles neuves trop hautes. « pli » corrige ce rapport : il est lu sur les tuiles en
// place quand on voit à la fois leurs rangs et leurs joints, sinon il vient de la pente habituelle de ce genre de toit.
// photo : canvas ; versants : [{ coins, L, R, focale, haut, masque, aire, lucarnes }]
// → { echelles, plis (un par versant : largeur = L × echelle, rampant = R × echelle × pli), ancienne, surete }
const TUILES_COURANTES = { mecanique: [0.215, 0.345, 0.13, 0.07], plate: [0.17, 0.1, 0.08, 0.14] };
const PENTES = { mecanique: [30, 50], plate: [42, 58] };
export function echelleVersants(photo, versants) {
  const W = photo.width, H = photo.height, d = photo.getContext('2d').getImageData(0, 0, W, H).data;
  const grand = Math.max(...versants.map((v) => v.aire)), PAS = 0.02;
  const Rm = versants.find((v) => v.aire === grand).R;
  // un plan bien plus grand que le versant principal est un plan mal deviné (vu trop en biais) : écarté, échelle 0
  const bon = (v) => v.R < 3.2 * Rm && v.R > 0;
  const vs = versants.map((v) => { const vu = bon(v) && v.aire > 0.04 * grand; return { v, poids: bon(v) ? Math.sqrt(v.aire / grand) : 0, col: vu ? repetition(d, W, H, v, true, Rm) : null, rang: vu ? repetition(d, W, H, v, false, Rm) : null }; });
  const tot = Math.max(0.8, vs.reduce((s, q) => s + (q.col || q.rang ? q.poids : 0), 0));
  // i : échelle des largeurs ; e : décalage de l'échelle du rampant (pli)
  const k0 = Math.log(1.2 / Rm), nk = Math.ceil(Math.log(30) / PAS), marge = Math.round(0.8 / PAS), libre = Math.round(0.8 / PAS), n = nk + 2 * marge;
  let best = null;
  for (const ancienne of ['mecanique', 'plate']) {
    const [tc, tr, sc, sr] = TUILES_COURANTES[ancienne];
    // note de chaque versant pour chaque échelle ; la largeur et le pureau exacts de l'ancienne tuile sont inconnus
    const lire = (axe, t, st, de, m) => { const r = new Float32Array(m); if (axe) for (let i = 0; i < m; i++) { const e = Math.exp(k0 + (i - de) * PAS); for (let q = -2; q <= 2; q += 0.4) r[i] = Math.max(r[i], peigne(axe, t * Math.exp(q * st) / e) - 0.05 * q * q); } return r; };
    const notes = vs.map(({ v, col, rang }) => {
      const C = lire(col, tc, sc, marge, n), Q = lire(rang, tr, sr, marge + libre, n + 2 * libre), note = new Float32Array(n), pli = new Int16Array(n), p0 = Math.log(pliHabituel(v, W, H, PENTES[ancienne])) / PAS;
      for (let i = 0; i < n; i++) { let m = -9; for (let e = -libre; e <= libre; e++) { const t = Q[i + libre + e] - 0.12 * ((e - p0) * PAS / 0.3) ** 2; if (t > m) { m = t; pli[i] = e; } } note[i] = C[i] + m; }
      return { note, pli };
    });
    for (let i = 0; i < nk; i++) {
      let s = 0; const ecarts = [], plis = [];
      for (const [j, { v, poids, col, rang }] of vs.entries()) {
        let m = notes[j].note[i + marge], o = 0;
        if (col || rang) for (let q = -marge; q <= marge; q++) { const t = notes[j].note[i + marge + q] - 0.12 - 0.6 * (q * PAS) ** 2; if (t > m) { m = t; o = q; } }
        const e = Math.exp(k0 + (i + o) * PAS), k = Math.exp(notes[j].pli[i + marge + o] * PAS), ramp = e * k * v.R; ecarts.push(bon(v) ? e : 0); plis.push(k);
        s += poids / tot * m;
        // garde-fou : le rampant d'une maison fait le plus souvent entre 3 et 10 m
        if (poids && v.aire === grand) s -= 1.2 * (Math.max(0, Math.log(3.5 / ramp)) + Math.max(0, Math.log(ramp / 12)));
        if (v.aire > 0.3 * grand) s -= poids / tot * Math.min(1.5, 0.13 * (Math.log(ramp / 5.5) / 0.5) ** 2 + 0.05 * Math.max(0, Math.log(e * v.L / 16) / 0.5) ** 2 + 0.12 * Math.max(0, Math.log(6 / (e * v.L)) / 0.5) ** 2);
        // une lucarne ordinaire fait entre 1,2 m et 2,2 m de large à l'égout, une grande lucarne à deux fenêtres un peu plus
        const lu = v.lucarnes || []; for (const l of lu) { const [c, t] = l.faces.length > 1 || l.aretes.some((a) => a.type === 'aretier') ? [1.6, 0.3] : [2.4, 0.4]; s -= poids / tot * Math.min(0.8, 0.12 * (Math.log(e * l.faces[l.faces.length - 1].L / c) / t) ** 2) / lu.length; }
      }
      if (ancienne === 'plate') s -= 0.03;
      if (!best || s > best.surete) best = { surete: s, echelles: ecarts, plis, ancienne };
    }
  }
  return best;
}

// Rapport attendu entre le vrai rampant et le rampant deviné : 1 quand la pente devinée est celle d'un toit ordinaire
function pliHabituel(v, W, H, [mini, maxi]) {
  const T = homographie([[0, 0], [v.L, 0], [v.L, v.R], [0, v.R]], v.coins), f = v.focale || v.f; if (!T || !f || !v.haut) return 1;
  const col = (k) => [(T[k] - W / 2 * T[6 + k]) / f, (T[3 + k] - H / 2 * T[6 + k]) / f, T[6 + k]], scal = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unite = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
  const a = col(0), b = col(1), c = col(2), s = unite(b), u = unite([0, 1, 2].map((i) => c[i] + a[i] * v.L / 2 + b[i] * v.R / 2)), sh = scal(s, v.haut), pente = Math.asin(Math.min(1, Math.max(-1, -sh))) * 180 / Math.PI;
  const but = Math.min(maxi, Math.max(mini, pente)) * Math.PI / 180, e = unite(s.map((x, i) => x - sh * v.haut[i])), t = e.map((x, i) => x * Math.cos(but) - v.haut[i] * Math.sin(but));
  const vue = (w) => Math.sqrt(Math.max(0.01, 1 - scal(w, u) ** 2)); // part de la longueur que l'on voit
  return Math.min(1.8, Math.max(0.5, vue(s) / vue(t)));
}

// Dessin répété d'un versant le long de ses rangs (col) ou de sa pente : autocorrélation dans le plan redressé
function repetition(d, W, H, v, col, Rmax) {
  const T = homographie([[0, 0], [v.L, 0], [v.L, v.R], [0, v.R]], v.coins); if (!T) return null;
  // finesse de la photo : pixels par unité, là où elle est la meilleure
  let dens = 0;
  for (const u of [0.1, 0.5, 0.9]) for (const w of [0.1, 0.5, 0.9]) { const x = u * v.L, y = w * v.R, h = 0.01 * v.R, p = appliquer(T, x, y), q = col ? appliquer(T, x + h, y) : appliquer(T, x, y + h); if (p[0] > 0 && p[1] > 0 && p[0] < W && p[1] < H) dens = Math.max(dens, Math.hypot(p[0] - q[0], p[1] - q[1]) / h); }
  if (!(dens > 0)) return null;
  const pas = Math.max(0.8 / dens, Rmax / 900), long = col ? v.L : v.R, large = col ? v.R : v.L;
  const n = Math.min(900, Math.round(long / pas)), m = Math.min(160, Math.max(20, Math.round(large / pas / 2)));
  const maxLag = Math.min(Math.round(0.45 * n), Math.round(0.42 * Rmax / pas)); if (n < 24 || maxLag < 8) return null;
  const som = new Float64Array(maxLag + 1), nb = new Float64Array(maxLag + 1), r = Math.max(4, Math.round(maxLag / 5));
  const val = new Float32Array(n), ok = new Uint8Array(n), z = new Float32Array(n), A = new Float64Array(n + 1), B = new Float64Array(n + 1);
  let energie = 0, ne = 0;
  for (let j = 0; j < m; j++) {
    let c = 0;
    for (let i = 0; i < n; i++) {
      const a = (i + 0.5) * pas, b = (j + 0.5) / m * large, [x, y] = col ? appliquer(T, a, b) : appliquer(T, b, a);
      ok[i] = 0; val[i] = 0;
      if (x > 0 && y > 0 && x < W - 1 && y < H - 1) {
        const xi = x | 0, yi = y | 0, k = yi * W + xi;
        if (v.masque[k]) { const fx = x - xi, fy = y - yi, l = (q) => 0.299 * d[q * 4] + 0.587 * d[q * 4 + 1] + 0.114 * d[q * 4 + 2]; val[i] = (l(k) * (1 - fx) + l(k + 1) * fx) * (1 - fy) + (l(k + W) * (1 - fx) + l(k + W + 1) * fx) * fy; ok[i] = 1; c++; }
      }
      A[i + 1] = A[i] + val[i]; B[i + 1] = B[i] + ok[i];
    }
    if (c < 20) continue;
    // sans la lumière lente, et sans laisser une tache très contrastée tout décider
    for (let i = 0; i < n; i++) if (ok[i]) { const a = Math.max(0, i - r), b = Math.min(n, i + r + 1), mo = (A[b] - A[a]) / (B[b] - B[a]); z[i] = Math.max(-0.35, Math.min(0.35, (val[i] - mo) / (mo + 12))); energie += z[i] * z[i]; ne++; } else z[i] = 0;
    for (let k = 0; k <= maxLag; k++) { let s = 0, q = 0; for (let i = 0; i + k < n; i++) if (ok[i] && ok[i + k]) { s += z[i] * z[i + k]; q++; } som[k] += s; nb[k] += q; }
  }
  if (!ne || energie / ne < 1e-6) return null;
  const e0 = energie / ne, ac = new Float32Array(maxLag + 1); for (let k = 0; k <= maxLag; k++) ac[k] = nb[k] > 200 ? som[k] / nb[k] / e0 : NaN;
  const pics = []; for (let k = 3; k < maxLag; k++) if (ac[k] > 0.1 && ac[k] > ac[k - 1] && ac[k] >= ac[k + 1] && ac[k] - Math.min(...ac.slice(k >> 1, k)) > 0.15) pics.push([k * pas, ac[k]]);
  return { ac, pas, pics };
}

// Une vraie répétition de pas p : ressemblance à p plus forte qu'entre deux tuiles (p/2 et 1,5 p), et sans pic plus
// court dont p serait un multiple (deux ou trois tuiles au lieu d'une)
function peigne({ ac, pas, pics }, p) {
  const lire = (x) => { const t = x / pas, i = t | 0; return i + 1 < ac.length ? ac[i] * (1 - t + i) + ac[i + 1] * (t - i) : NaN; };
  if (p / pas < 2.5) return 0;
  const a = lire(p), b = lire(p / 2), c = lire(1.5 * p); if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  const s = a - 0.5 * (b + (Number.isNaN(c) ? b : c));
  for (const [l, v] of pics) { const q = p / l, n = Math.round(q); if (n >= 2 && n <= 9 && Math.abs(q - n) < 0.12 * n && v > 0.4 * a) return 0; }
  return Math.max(0, s - 0.06); // en dessous, c'est du bruit
}

// Dessin des tuiles neuves : chaque type de tuile a sa forme en relief (hauteur en mètres), éclairée par le soleil et
// regardée depuis l'endroit où la photo a été prise. On calcule un petit motif (une tuile de large, deux rangs de haut)
// qui se répète sur tout le versant : nez de tuile visible, ombre portée sur le rang du dessous, creux plus sombres.
// Aucune photo de tuile n'est collée ici : la couleur vient du coloris choisi, une seule teinte pour tout le toit.

const doux = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Forme de la tuile d'après le modèle du catalogue, relevée sur les photos des fabricants
export function profilTuile(tuile, mode) {
  const nom = `${tuile.modeleId || ''} ${tuile.nom || ''}`.toLowerCase(), teinte = `${tuile.coloris || ''}`.toLowerCase();
  const l = (Number(tuile.largeurUtile) || 20) / 100, p = (Number(tuile.pureau) || 30) / 100;
  let forme;
  if (/ecaille|écaille/.test(nom)) forme = 'ecaille';
  else if (/losang|1mo\b|montchanin/.test(nom)) forme = 'losange';
  else if (/alegra/.test(nom)) forme = 'rouleau';
  else if (/panne|santenay|vhv|volnay|1vpv/.test(nom)) forme = 'onde';
  else if (/fleurie|1cn|nuits|tempete|tempête/.test(nom)) forme = 'nervure';
  else if (/tradi|1tcu|universelle/.test(nom)) forme = 'cote';
  else if (/ultima/.test(nom)) forme = 'striee';
  else if (tuile.famille === 'plate' || p < 0.13) forme = 'plate';
  else if (/actua|nueva|elfino|elys|rully|giverny/.test(nom)) forme = 'grande';
  else forme = p > 0.2 ? 'onde' : 'plate';
  const droit = ['onde', 'rouleau', 'nervure', 'cote', 'striee'].includes(forme) || (forme === 'losange' && mode !== 'croise');
  // émail et engobe brillants renvoient le ciel ; la terre cuite naturelle presque pas
  const brillant = /mail|satin|brillant|titane/.test(teinte) ? 0.5 : /ardois|anthrac|noir|gris|engob|amarante|aubergine|havane|brun/.test(teinte) ? 0.22 : 0.07;
  return { forme, l, p, decal: droit ? 0 : 0.5, brillant, ep: { plate: 0.015, ecaille: 0.015, grande: 0.02, striee: 0.022, onde: 0.027, rouleau: 0.027, nervure: 0.027, cote: 0.027, losange: 0.028 }[forme] };
}

// Bosse arrondie autour de c (en part de largeur), plus raide d'un côté que de l'autre
const bosse = (x, c, g, d) => { let e = x - c; e -= Math.round(e); const t = e < 0 ? e / g : e / d; return Math.abs(t) < 1 ? (0.5 + 0.5 * Math.cos(Math.PI * t)) : 0; };
// Rouleau : dos rond, flancs qui tombent
const rouler = (x, c, g, d) => { let e = x - c; e -= Math.round(e); const t = e < 0 ? e / g : e / d; return Math.abs(t) < 1 ? (1 - t * t) ** 0.8 : 0; };
// Nervure pressée : dessus plat (demi-largeur « plat ») et flancs de largeur « flanc »
const cordon = (x, c, plat, flanc) => { let e = Math.abs(x - c); e = Math.min(e, 1 - e); return 1 - doux(plat, plat + flanc, e); };

// Hauteur (m) au point u (le long du rang), y (vers le faîtage, 0 = nez d'un rang)
function hauteur({ forme, l, p, decal, ep }, u, y) {
  let i = Math.floor(y / p), dv = y - i * p;
  const place = (rang) => { const v = u / l + ((((rang % 2) + 2) % 2) ? decal : 0); return v - Math.floor(v); };
  let x = place(i);
  // nez arrondi : quart de rond de rayon r
  const nez = (d, r) => (d < r ? r - Math.sqrt(Math.max(0, r * r - (r - d) ** 2)) : 0);
  if (forme === 'ecaille') {
    const r = l / 2, rond = (t) => { const d = (t - 0.5) * l; return Math.min(p * 0.98, r - Math.sqrt(Math.max(0, r * r - d * d))); };
    for (let k = 0; k < 2 && dv < rond(x); k++) { i -= 1; dv += p; x = place(i); }
    return ep * (1 - dv / (2.4 * p)) - nez(Math.max(0, dv - rond(x)), 0.004) - 0.007 * (1 - doux(0, 0.0025, Math.min(x, 1 - x) * l));
  }
  const a = Math.min(x, 1 - x) * l, v = dv / p; // a : distance au joint de côté
  let z = ep * (1 - v);
  const joint = (creux, large) => { z -= creux * (1 - doux(0.2 * large, large, a)); };
  if (forme === 'plate') { z += 0.002 * (1 - (2 * x - 1) ** 2) - nez(dv, 0.0035); joint(0.008, 0.002); }
  else if (forme === 'grande') { z -= nez(dv, 0.005); joint(0.01, 0.003); }
  else if (forme === 'striee') { z += 0.004 * bosse((x * 13) % 1, 0.5, 0.5, 0.5) - nez(dv, 0.006); joint(0.012, 0.004); }
  else if (forme === 'onde') { z += Math.min(0.042, 0.2 * l) * bosse(x, 0.72, 0.46, 0.3) - nez(dv, 0.011); joint(0.007, 0.004); }
  else if (forme === 'rouleau') { z += 0.038 * rouler(x, 0.77, 0.27, 0.21) - nez(dv, 0.01); joint(0.008, 0.004); }
  else if (forme === 'nervure') { z += 0.024 * cordon(x, 0.13, 0.05, 0.075) * (1 + 0.25 * (1 - doux(0, 0.15, v))) + 0.003 * (2 * x - 1.2) ** 2 - nez(dv, 0.01); joint(0.01, 0.004); }
  else if (forme === 'cote') { z += 0.016 * cordon(x, 0.1, 0.07, 0.05) + 0.014 * cordon(x, 0.56, 0.035 + 0.05 * doux(0.62, 0.86, v), 0.05) - nez(dv, 0.011); joint(0.011, 0.004); }
  else {
    // losangée : large bande nervurée le long du joint, losange à facettes au milieu, deux coins relevés au nez
    z += 0.017 * cordon(x, 0.14, 0.095, 0.045) - 0.004 * (cordon(x, 0.1, 0.004, 0.016) + cordon(x, 0.18, 0.004, 0.016)) - nez(dv, 0.011); joint(0.011, 0.004);
    const c = Math.abs(x - 0.63), t = c / 0.13 + Math.abs(v - 0.62) / 0.2; if (t < 1) z += 0.013 * (1 - t) ** 0.8;
    if (c < 0.33) z += 0.011 * doux(0, 0.35, c / 0.33 - v / 0.27 - 0.12) * doux(0.33, 0.27, c);
  }
  return z;
}

// Motif d'un versant. vue, soleil : directions vers l'appareil photo et vers le soleil, dans le repère du versant
// [le long du rang, vers le faîtage, vers l'extérieur]
export function motifTuile(prof, vue, soleil) {
  const { l, p } = prof, hautM = 2 * p, w = 128, h = [64, 128, 256, 512].reduce((a, b) => (Math.abs(Math.log(b / w / (hautM / l))) < Math.abs(Math.log(a / w / (hautM / l))) ? b : a));
  const du = l / w, dy = hautM / h, H = new Float32Array(w * h);
  let zm = 0; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const z = hauteur(prof, (i + 0.5) * du, (j + 0.5) * dy); H[j * w + i] = z; if (z > zm) zm = z; }
  const mw = w - 1, mh = h - 1; // tailles : puissances de 2
  const lire2 = (T, u, y) => { const a = u / du - 0.5, b = y / dy - 0.5, x0 = Math.floor(a), y0 = Math.floor(b), fx = a - x0, fy = b - y0, i0 = x0 & mw, i1 = (x0 + 1) & mw, j0 = (y0 & mh) * w, j1 = ((y0 + 1) & mh) * w; return (T[j0 + i0] * (1 - fx) + T[j0 + i1] * fx) * (1 - fy) + (T[j1 + i0] * (1 - fx) + T[j1 + i1] * fx) * fy; };
  const lire = (u, y) => lire2(H, u, y);
  // part du ciel vue depuis chaque point : ce que cachent les bosses et le nez du rang du dessus, dans 8 directions
  const ciel = new Float32Array(w * h), PORTEES = [0.004, 0.009, 0.017, 0.03, 0.05];
  const dirs = Array.from({ length: 8 }, (_, k) => [Math.cos(k * Math.PI / 4 + 0.2), Math.sin(k * Math.PI / 4 + 0.2)]);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const u = (i + 0.5) * du, y = (j + 0.5) * dy, z = H[j * w + i]; let s = 0;
    for (const [c, d] of dirs) { let t = 0; for (const r of PORTEES) { const q = (H[(Math.floor((y + d * r) / dy) & mh) * w + (Math.floor((u + c * r) / du) & mw)] - z) / r; if (q > t) t = q; } s += 1 - t / Math.sqrt(1 + t * t); }
    ciel[j * w + i] = s / 8;
  }
  // vue trop rasante : bornée, sinon le motif s'étire sans fin
  let [vu, vy, vz] = vue; vz = Math.max(vz, 0.16); const [su, sy, sz] = soleil;
  const d = new Float32Array(w * h), z0 = zm * 0.4, e = 0.0016;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const u0 = (i + 0.5) * du, y0 = (j + 0.5) * dy;
    // premier point de la tuile rencontré par le regard
    let z = zm + 0.001, u, y; const pas = (zm + 0.012) / 40;
    for (let k = 0; k < 60; k++) { const t = (z - z0) / vz; u = u0 + t * vu; y = y0 + t * vy; if (lire(u, y) >= z) break; z -= pas; }
    { let a = z, b = z + pas; for (let k = 0; k < 4; k++) { const m = (a + b) / 2, t = (m - z0) / vz; if (lire(u0 + t * vu, y0 + t * vy) >= m) a = m; else b = m; } z = a; const t = (z - z0) / vz; u = u0 + t * vu; y = y0 + t * vy; }
    const gx = (lire(u + e, y) - lire(u - e, y)) / (2 * e), gy = (lire(u, y + e) - lire(u, y - e)) / (2 * e), n = Math.hypot(gx, gy, 1);
    const lam = Math.max(0, (-gx * su - gy * sy + sz) / n);
    // ombre portée, de plus en plus floue en s'éloignant de ce qui la fait
    let ombre = 1; const z1 = z + 0.0012;
    for (let k = 1; k <= 30; k++) { const s = k * 0.0036, q = lire(u + su / sz * s, y + sy / sz * s) - z1 - s; if (q > -0.001) { ombre = Math.min(ombre, Math.max(0, 1 - (q + 0.001) / (0.002 + 0.12 * s))); if (!ombre) break; } if (z1 + s > zm) break; }
    // le flanc d'une bosse ou un nez de tuile voit moins le ciel que le plat, et renvoie un peu de la lumière du rang du dessous
    const voit = lire2(ciel, u, y) ** 1.35 * (0.55 + 0.45 / n);
    // reflet : le ciel, plus fort en vue rasante, et une lueur du soleil
    const nv = Math.max(0, (-gx * vu - gy * vy + vz) / n), hu = su + vu, hy = sy + vy, hz = sz + vz, nh = Math.max(0, (-gx * hu - gy * hy + hz) / n / Math.hypot(hu, hy, hz));
    const reflet = prof.brillant * voit * (0.25 + 1.6 * (1 - nv) ** 4 + 1.3 * nh ** 24 * ombre) + 0.05 * nh ** 12 * ombre;
    d[j * w + i] = 0.13 + 0.36 * voit + 0.6 * lam * ombre / Math.max(0.35, sz) + reflet; // 0,13 : lumière renvoyée par les tuiles voisines, même au fond d'un creux
  }
  let m = 0; for (const v of d) m += v; m /= d.length;
  for (let i = 0; i < d.length; i++) d[i] /= m;
  // niveaux de plus en plus petits, pour les tuiles vues de loin
  const niveaux = [{ w, h, d }];
  while (niveaux[niveaux.length - 1].w > 1 || niveaux[niveaux.length - 1].h > 1) {
    const a = niveaux[niveaux.length - 1], W = Math.max(1, a.w >> 1), Hh = Math.max(1, a.h >> 1), q = new Float32Array(W * Hh), kx = a.w / W, ky = a.h / Hh;
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) { let s = 0; for (let b = 0; b < ky; b++) for (let c = 0; c < kx; c++) s += a.d[(y * ky + b) * a.w + x * kx + c]; q[y * W + x] = s / (kx * ky); }
    niveaux.push({ w: W, h: Hh, d: q });
  }
  return { niveaux, l, hautM, p, decal: prof.decal, forme: prof.forme, tu: w / l, ty: h / hautM };
}

function lireNiveau({ w, h, d }, u, v) {
  const a = u * w - 0.5, b = v * h - 0.5, x0 = Math.floor(a), y0 = Math.floor(b), fx = a - x0, fy = b - y0, mx = w - 1, my = h - 1; // tailles : puissances de 2
  const j0 = (y0 & my) * w, j1 = ((y0 + 1) & my) * w, i0 = x0 & mx, i1 = (x0 + 1) & mx;
  return (d[j0 + i0] * (1 - fx) + d[j0 + i1] * fx) * (1 - fy) + (d[j1 + i0] * (1 - fx) + d[j1 + i1] * fx) * fy;
}

// Valeur du motif au point (X, Y) du versant, en mètres ; (ax, ay) et (bx, by) : ce que couvrent un pixel à droite et un
// pixel en bas. Plusieurs lectures le long du grand axe : les rangs restent nets quand le toit est vu en biais.
export function lireMotif(M, X, Y, ax, ay, bx, by) {
  const { tu, ty, niveaux } = M;
  const la = Math.hypot(ax * tu, ay * ty), lb = Math.hypot(bx * tu, by * ty), grand = Math.max(la, lb, 1e-6), petit = Math.max(Math.min(la, lb), grand / 8);
  const n = Math.max(1, Math.min(8, Math.round(grand / petit))), lod = Math.min(niveaux.length - 1, Math.max(0, Math.log2(Math.max(1, petit)))), k = Math.floor(lod), f = lod - k;
  const [cx, cy] = la > lb ? [ax, ay] : [bx, by], N0 = niveaux[k], N1 = niveaux[Math.min(k + 1, niveaux.length - 1)];
  let s = 0;
  for (let q = 0; q < n; q++) {
    const t = (q + 0.5) / n - 0.5, u = (X + cx * t) / M.l, v = (Y + cy * t) / M.hautM;
    s += lireNiveau(N0, u, v) * (1 - f) + (f > 0.02 ? lireNiveau(N1, u, v) * f : lireNiveau(N0, u, v) * f);
  }
  return s / n;
}

// Nombre au hasard (-1 à 1), toujours le même pour une même tuile
function hasard(a, b, sel = 0) {
  let h = Math.imul(a ^ 0x9e37, 374761393) ^ Math.imul(b ^ 0x79b9, 668265263) ^ Math.imul(sel, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return ((h >>> 0) / 4294967295 - 0.5) * 2;
}
// Le même, adouci entre deux points : ondulation lente d'un rang, grain de la terre cuite
function onduler(x, y, sel) {
  const a = Math.floor(x), b = Math.floor(y); let u = x - a, v = y - b; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  return (hasard(a, b, sel) * (1 - u) + hasard(a + 1, b, sel) * u) * (1 - v) + (hasard(a, b + 1, sel) * (1 - u) + hasard(a + 1, b + 1, sel) * u) * v;
}

const unite = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const scal = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const croix = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];

// Directions du regard et du soleil dans le repère d'un versant, à partir de sa transformation Hm (mètres → photo), et part
// de lumière que ce versant reçoit (un pan tourné vers le soleil est plus clair que son voisin)
export function eclairage(Hm, larg, ramp, W, H, focale, haut, cote = -1) {
  // pan placé par trois points : pas de perspective connue, on suppose un toit vu du sol
  if (Math.abs(Hm[6]) + Math.abs(Hm[7]) < 1e-9) return { vue: unite([0, -0.75, 0.66]), soleil: unite([cote * 0.45, 0.42, 0.78]), recoit: 0.85 };
  const f = focale || 0.8 * Math.max(W, H), cx = W / 2, cy = H / 2, col = (k) => [(Hm[k] - cx * Hm[6 + k]) / f, (Hm[3 + k] - cy * Hm[6 + k]) / f, Hm[6 + k]];
  let a = col(0), b = col(1), c = col(2);
  let P = [0, 1, 2].map((i) => a[i] * larg / 2 + b[i] * ramp / 2 + c[i]); if (P[2] < 0) { a = a.map((v) => -v); b = b.map((v) => -v); P = P.map((v) => -v); }
  // un mètre de rampant vaut un mètre de largeur : si la pente devinée ne le dit pas, elle est corrigée (la photo ne montre
  // pas de combien un versant s'éloigne de nous, seulement sa hauteur et sa largeur apparentes)
  { const u = unite(P), la = Math.hypot(...a), bu = scal(b, u), vu = b.map((x, i) => x - bu * u[i]), t2 = la * la - scal(vu, vu), t = t2 > 0 ? Math.sqrt(t2) * (bu > 0 ? 1 : -1) : 0; b = vu.map((x, i) => x + t * u[i]); }
  const r = unite(a), n = unite(croix(a, b)), s = croix(n, r), dehors = n.map((v) => -v), monte = s.map((v) => -v);
  const v = unite(P.map((x) => -x)), rep = (d) => [scal(d, r), scal(d, monte), scal(d, dehors)];
  // soleil derrière le photographe, d'un côté, assez haut ; toujours un peu au-dessus du faîtage pour que le nez
  // de chaque rang fasse son ombre
  const u = haut || unite([0, -0.99, 0.14]), dr = unite([0, 1, 2].map((i) => (i === 0 ? 1 : 0) - u[0] * u[i])), av = unite([0, 1, 2].map((i) => (i === 2 ? 1 : 0) - u[2] * u[i]));
  const sol = [0, 1, 2].map((i) => 0.74 * (cote * 0.9 * dr[i] - 0.43 * av[i]) + 0.67 * u[i]), q = rep(sol);
  return { vue: rep(v), soleil: unite([Math.max(-0.75, Math.min(0.75, q[0])), Math.max(0.3, Math.min(0.7, q[1])), Math.max(0.5, q[2])]), recoit: 0.4 + 0.6 * Math.max(0, q[2]) };
}

// Pose le motif sur un versant : clarté (1 = moyenne) de chaque pixel couvert, écrite dans « clarte »
// Hinv : photo → mètres (0 en haut à gauche du versant, vers la droite et vers l'égout)
// Une seule teinte, mais pas un papier peint : chaque tuile est posée à quelques millimètres près, prend un peu plus ou un
// peu moins la lumière que sa voisine, et la terre cuite a du grain.
const VARIE = { plate: 0.05, ecaille: 0.05, grande: 0.032 };
export function poserMotif(M, Hinv, ramp, garde, clarte, W, H) {
  const h = Hinv, { l, p, decal } = M, jeu = Math.min(0.005, 0.03 * p), varie = VARIE[M.forme] || 0.028;
  const colonne = (u, r) => Math.floor(u / l + ((r & 1) ? decal : 0));
  const nez = (u, r) => jeu * (0.6 * hasard(r, colonne(u, r), 1) + 0.9 * onduler(u / 1.3, r * 0.45, 2)); // le nez de cette tuile est un peu plus haut ou plus bas
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (!garde[i]) continue;
    const px = x + 0.5, py = y + 0.5, X = h[0] * px + h[1] * py + h[2], Y = h[3] * px + h[4] * py + h[5], Z = h[6] * px + h[7] * py + h[8], z2 = Z * Z;
    const u = X / Z, v = ramp - Y / Z, ax = (h[0] * Z - X * h[6]) / z2, ay = -(h[3] * Z - Y * h[6]) / z2, bx = (h[1] * Z - X * h[7]) / z2, by = -(h[4] * Z - Y * h[7]) / z2;
    // rang et tuile de ce point, puis lecture du motif avec le petit décalage de cette tuile
    let r = Math.floor(v / p); const f = v - r * p;
    if (M.forme === 'ecaille') { for (let q = 0; q < 2; q++) { const d = (u / l + ((r & 1) ? decal : 0) - colonne(u, r) - 0.5) * l; if (v - r * p < Math.min(p * 0.98, l / 2 - Math.sqrt(Math.max(0, l * l / 4 - d * d)))) r--; else break; } }
    else if (f < 2 * jeu && f < nez(u, r)) r--; else if (p - f < 2 * jeu && f - p >= nez(u, r + 1)) r++;
    const c = colonne(u, r), taille = Math.max(Math.hypot(ax, ay), Math.hypot(bx, by));
    let k = M.forme === 'ecaille' ? lireMotif(M, u, v, ax, ay, bx, by) : lireMotif(M, u + 0.0015 * hasard(r, c, 3), v - nez(u, r), ax, ay, bx, by);
    k *= 1 + varie * hasard(r, c, 4) + 0.022 * onduler(u / 1.7, v / 1.1, 5);
    if (taille < 0.03) k *= 1 + 0.035 * Math.min(1, 0.012 / taille) * (0.6 * onduler(u / 0.035, v / 0.05, 6) + 0.6 * onduler(u / 0.012, v / 0.014, 7));
    clarte[i] = k;
  }
}

// Tuiles faîtières et arêtiers (demi-ronds de 40 cm, joint à recouvrement), rives et noues, dessinés sur la clarté.
// aretes : { type, p, q, dp, dq (pixels par mètre à chaque bout), long (m), nx, ny (vers le dehors, si bord du toit), fonce (noue) }
export function poserAretes(aretes, garde, clarte, W, H, cote = -1) {
  const demi = { faitage: 0.095, aretier: 0.095, rive: 0.06, noue: 0.035 };
  for (const type of ['noue', 'rive', 'aretier', 'faitage']) for (const a of aretes) {
    if (a.type !== type) continue;
    const lx = a.q[0] - a.p[0], ly = a.q[1] - a.p[1], L = Math.hypot(lx, ly); if (L < 6) continue;
    const ux = lx / L, uy = ly / L; let nx = -uy, ny = ux; if (ny < 0 || (ny === 0 && nx < 0)) { nx = -nx; ny = -ny; } // vers le bas de la photo
    const wp = Math.max(0.6, demi[type] * a.dp), wq = Math.max(0.6, demi[type] * a.dq), wm = Math.max(wp, wq);
    // au bord du toit, la tuile est posée à l'intérieur du bord
    const dec = a.bord ? -(a.nx * nx + a.ny * ny) * 0.9 : 0; const dehors = a.nx * nx + a.ny * ny > 0 ? 1 : -1;
    const m = wm * 3.6 + 2, xa = Math.max(0, Math.floor(Math.min(a.p[0], a.q[0]) - m)), xb = Math.min(W - 1, Math.ceil(Math.max(a.p[0], a.q[0]) + m)), ya = Math.max(0, Math.floor(Math.min(a.p[1], a.q[1]) - m)), yb = Math.min(H - 1, Math.ceil(Math.max(a.p[1], a.q[1]) + m));
    // le soleil vient d'en haut et d'un côté : (lx, ly) sur la photo, vu en travers de l'arête
    const lum = Math.max(-0.85, Math.min(0.85, 0.75 * nx * cote - 0.7 * ny)), face = Math.sqrt(1 - lum * lum);
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
      const i = y * W + x; if (!garde[i]) continue;
      const X = x + 0.5 - a.p[0], Y = y + 0.5 - a.p[1], t = (X * ux + Y * uy) / L; if (t < -0.004 || t > 1.004) continue;
      const w = wp + (wq - wp) * t, px = 0.5 / w, brut = (X * nx + Y * ny) / w - dec;
      if (type === 'noue') { const k = Math.max(0, 1 - Math.max(0, Math.abs(brut) - 0.7) / (0.6 + 2 * px)); clarte[i] *= 1 - (a.fonce || 0.55) * Math.min(1, k); continue; }
      if (Math.abs(brut) > 3.4) continue;
      // chaque pièce recouvre la suivante : un bourrelet un peu plus large, puis son ombre sur la pièce d'après
      const mt = (a.debut || 0) + a.long * (t * wq) / ((1 - t) * wp + t * wq), pas = type === 'rive' ? 0.34 : 0.4, f = (mt / pas - Math.floor(mt / pas)) * pas, ps = Math.max(demi[type] / w, 1e-3);
      const net = Math.min(1, 0.03 / ps), bourrelet = net * (1 - doux(0.045, 0.075, f)), gros = 1 + (type === 'rive' ? 0.06 : 0.13) * bourrelet, d = brut / gros, ad = Math.abs(d);
      const plein = Math.min(1, Math.max(0, (1 - ad) / (2 * px) + 0.5));
      // vers le dehors, le côté rabattu de la rive (ou le flanc de la faîtière) descend jusqu'au bord du toit
      if (a.bord && d * dehors > 0 && plein < 1 && ad < 2.8) {
        const flanc = type === 'rive' ? 0.52 + 0.3 * Math.max(0, lum * dehors) : 0.42 + 0.4 * Math.max(0, lum * dehors);
        clarte[i] = plein * (type === 'rive' ? 0.62 : 0.5) + (1 - plein) * flanc * (1 - 0.35 * net * Math.max(0, 1 - Math.abs(f - 0.079) / (0.009 + ps / 2))); if (plein <= 0) continue;
      }
      // ombre de part et d'autre : de contact partout, et portée du côté opposé au soleil
      if (plein < 1 && !(a.bord && d * dehors > 0)) {
        const loin = ad - 1, portee = type === 'rive' ? 0.7 : 1.7, o = Math.max(0, 1 - loin / 0.45) * 0.34 + (d * lum < 0 ? Math.max(0, 1 - loin / portee) ** 0.7 * 0.42 * Math.abs(lum) : 0);
        clarte[i] *= 1 - Math.min(0.62, o) * (1 - plein); if (plein <= 0) continue;
      }
      const dd = Math.min(0.985, ad) * Math.sign(d), z = Math.sqrt(1 - dd * dd);
      // rive : profil en équerre à dessus presque plat ; faîtière et arêtier : demi-rond
      let c = type === 'rive' ? 0.5 + 0.62 * Math.max(0, face * Math.min(1, 1.6 * z) + lum * dd ** 3) : 0.34 + 0.12 * z + 0.74 * Math.max(0, z * face + dd * lum) ** 0.9;
      const apres = f - 0.075, trait = net * Math.max(0, 1 - Math.abs(apres - 0.004) / (0.009 + ps / 2)), ombre = apres > 0 ? net * Math.max(0, 1 - apres / 0.05) : 0;
      c *= (1 + 0.1 * bourrelet) * (1 - 0.45 * trait) * (1 - 0.25 * ombre) * (1 + 0.03 * hasard(Math.floor(mt / pas), type.length, 9));
      clarte[i] = clarte[i] * (1 - plein) + c * plein;
    }
  }
}

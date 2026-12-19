// Géométrie : homographies (4 points) et petites aides.

function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-12) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

// Homographie qui envoie src[i] -> dst[i] (4 points chacun). Renvoie 9 coefficients (h33 = 1).
export function homographie(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return h ? [...h, 1] : null;
}

// Transformation affine 3 points, mise sous forme d'homographie
export function affine(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 3; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0]); b.push(u);
    A.push([0, 0, 0, x, y, 1]); b.push(v);
  }
  const h = solve(A, b);
  return h ? [...h, 0, 0, 1] : null;
}

export function appliquer(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}

export function inverse(H) {
  const [a, b, c, d, e, f, g, h, i] = H;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-15) return null;
  const inv = [
    A, -(b * i - c * h), b * f - c * e,
    B, a * i - c * g, -(a * f - c * d),
    C, -(a * h - b * g), a * e - b * d,
  ].map((v) => v / det);
  return inv.map((v) => v / inv[8]);
}

export function pointDansPolygone(x, y, poly) {
  let dedans = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}

// Points du pan en vraie grandeur (m), dans l'ordre des poignées affichées :
// rectangle/trapèze : faîtage gauche, faîtage droite, égout droite, égout gauche
// triangle          : pointe, égout droite, égout gauche
export function pointsReels(pan, marge = 0) {
  const B = Number(pan.largeurBas) || 1;
  const R = Number(pan.rampant) || 1;
  if (pan.forme === 'triangle') return [[B / 2 + marge, marge], [B + marge, R + marge], [marge, R + marge]];
  const T = pan.forme === 'trapeze' ? Math.max(0.01, Number(pan.largeurHaut) || 0.01) : B;
  const d = (B - T) / 2;
  return [[d + marge, marge], [d + T + marge, marge], [B + marge, R + marge], [marge, R + marge]];
}

// Transformation plan réel (m) -> photo (px) pour un pan
export function transformPan(pan, marge = 0) {
  const src = pointsReels(pan, marge);
  return pan.forme === 'triangle' ? affine(src, pan.coins) : homographie(src, pan.coins);
}

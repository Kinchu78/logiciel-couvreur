// Rives, faîtages et arêtiers au bord du toit : la ligne droite trouvée d'abord ne couvre souvent qu'une partie du bord
// (lucarne devant, toit qui se relève à l'égout). On la prolonge des deux côtés en suivant le bord du versant. Là où le
// versant déborde d'un coup (toit d'un voisin de même couleur, derrière), la ligne continue tout droit et coupe ce qui dépasse.

const norme = (x, y) => { const m = Math.hypot(x, y) || 1; return [x / m, y / m]; };

// aretes : voir aretesVersants. Modifie les masques ; rend la nouvelle liste (« debut » : longueur déjà parcourue le long du bord)
export function prolongerBords({ W, H, masques, reperes, aretes }) {
  const G = Math.max(W, H), pas = Math.max(3, G * 0.006), tol = Math.max(3, G * 0.008), saut = Math.max(2, pas * 0.3), qui = new Int8Array(W * H).fill(-1);
  masques.forEach(({ masque }, k) => { for (let i = 0; i < W * H; i++) if (masque[i]) qui[i] = k; });
  const lire = (x, y) => { x = Math.floor(x); y = Math.floor(y); return x < 0 || y < 0 || x >= W || y >= H ? -2 : qui[y * W + x]; };
  const suivre = (a, k, depart, sens) => {
    const q = reperes[k], aveugle = a.type === 'faitage' ? 0.12 * G : 0.2 * G, marge = 0.01 * (q.y1 - q.y0);
    let pos = depart, dir = sens; const pts = [{ pos, vu: true }], [d0x, d0y] = sens, gauche = a.nx * -sens[1] + a.ny * sens[0] > 0 ? 1 : -1;
    for (let t = 0; t < 600; t++) {
      const n = [-dir[1] * gauche, dir[0] * gauche], x = pos[0] + dir[0] * pas, y = pos[1] + dir[1] * pas, en = (o) => lire(x + n[0] * o, y + n[1] * o);
      if (x < 2 || y < 2 || x > W - 3 || y > H - 3) break;
      let o = null; for (let u = tol; u >= -tol; u -= 0.5) if (en(u) === k && en(u - 1) === k) { o = u; break; }
      if (o === null) break; // le versant s'arrête
      const dehors = en(o + 3); if (o < saut && dehors >= 0 && dehors !== k) break; // un autre versant
      const c = q.sur(x, y); if (!c) break;
      if (a.type !== 'faitage' && (c[1] > q.y1 + marge || c[1] < q.y0 - marge)) break;
      const vu = o < saut; pos = vu ? [x + n[0] * o, y + n[1] * o] : [x, y];
      pts.push({ pos, vu });
      if (!vu) { let l = 0; for (let j = pts.length - 1; j > 0 && !pts[j].vu; j--) l += pas; if (l > aveugle) return pts.slice(0, pts.findLastIndex((p) => p.vu) + 1); continue; }
      const av = pts[Math.max(0, pts.length - 6)].pos, vrai = norme(pos[0] - av[0], pos[1] - av[1]);
      if (pts.length > 4) dir = norme(dir[0] * 0.8 + vrai[0] * 0.2, dir[1] * 0.8 + vrai[1] * 0.2);
      if (dir[0] * d0x + dir[1] * d0y < (a.type === 'faitage' ? 0.99 : 0.86)) break; // trop tourné : un autre bord
    }
    // fini en l'air : gardé seulement si la ligne est arrivée au bas (ou au haut) du versant
    const der = pts.findLastIndex((p) => p.vu), c = q.sur(...pts[pts.length - 1].pos);
    if (der < pts.length - 1 && (a.type === 'faitage' || !c || Math.min(Math.abs(c[1] - q.y1), Math.abs(c[1] - q.y0)) > 0.04 * (q.y1 - q.y0))) pts.length = der + 1;
    // un bout qui tourne trop suit déjà autre chose (coin du toit, lucarne) : retiré
    const net = a.type === 'faitage' ? 0.985 : 0.88;
    while (pts.length > 1) { const j = pts.length - 1, v = pts[Math.max(0, j - 3)].pos, w = norme(pts[j].pos[0] - v[0], pts[j].pos[1] - v[1]); if (w[0] * d0x + w[1] * d0y >= net) break; pts.pop(); }
    // ce qui dépasse de la partie droite n'est pas de ce toit
    if (a.type !== 'faitage') for (let j = 1; j < pts.length; j++) {
      if (pts[j].vu && pts[j - 1].vu) continue; const [px, py] = pts[j - 1].pos, [qx, qy] = pts[j].pos, l = Math.hypot(qx - px, qy - py), n = [-(qy - py) / l * gauche, (qx - px) / l * gauche];
      for (let s = 0; s < l; s += 0.4) for (let u = 1; u < 0.12 * G; u += 0.4) { const X = Math.floor(px + (qx - px) * s / l + n[0] * u), Y = Math.floor(py + (qy - py) * s / l + n[1] * u); if (X < 0 || Y < 0 || X >= W || Y >= H) break; const i = Y * W + X; if (qui[i] !== k) { if (masques[k].masque[i] || qui[i] !== -1) break; continue; } qui[i] = -1; masques[k].masque[i] = 0; masques[k].aire--; }
    }
    return pts;
  };
  const point = (q, x, y) => { const z = q.d / (q.n[0] * (x - W / 2) / q.f + q.n[1] * (y - H / 2) / q.f + q.n[2]); return { P: [(x - W / 2) / q.f * z, (y - H / 2) / q.f * z, z], z, dens: q.f / z }; };
  const out = aretes.filter((a) => !a.bord), faits = [];
  for (const a of aretes.filter((b) => b.bord).sort((b, c) => Math.hypot(c.q[0] - c.p[0], c.q[1] - c.p[1]) - Math.hypot(b.q[0] - b.p[0], b.q[1] - b.p[1]))) {
    const k = a.versant, u = norme(a.q[0] - a.p[0], a.q[1] - a.p[1]);
    // déjà couvert par une ligne plus longue
    let deja = 0; for (let t = 0; t <= 1; t += 0.1) { const x = a.p[0] + (a.q[0] - a.p[0]) * t, y = a.p[1] + (a.q[1] - a.p[1]) * t; if (faits.some((f) => f.k === k && f.pts.some(([X, Y]) => Math.hypot(X - x, Y - y) < pas * 2))) deja++; }
    if (deja > 5) continue;
    const debut = suivre(a, k, a.p, [-u[0], -u[1]]).slice(1).reverse().map((p) => p.pos), fin = suivre(a, k, a.q, u).slice(1).map((p) => p.pos);
    // bout tremblant adouci, puis réduit à quelques droites
    const lisse = (l) => l.map((p, i) => { const v = l.slice(Math.max(0, i - 2), i + 3); return i === 0 || i === l.length - 1 ? p : [v.reduce((s, c) => s + c[0], 0) / v.length, v.reduce((s, c) => s + c[1], 0) / v.length]; });
    const ligne = [...reduire(lisse([...debut, a.p]), Math.max(1.2, G * 0.0012)), ...reduire(lisse([a.q, ...fin]), Math.max(1.2, G * 0.0012))], pts = [];
    for (let j = 1; j < ligne.length; j++) { const [p, q] = [ligne[j - 1], ligne[j]], n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / pas) || 1; for (let t = 0; t <= n; t++) pts.push([p[0] + (q[0] - p[0]) * t / n, p[1] + (q[1] - p[1]) * t / n]); }
    faits.push({ k, pts });
    const gauche = a.nx * -u[1] + a.ny * u[0] > 0 ? 1 : -1; let parcouru = 0;
    for (let j = 1; j < ligne.length; j++) {
      const p = ligne[j - 1], q = ligne[j], A = point(reperes[k], ...p), B = point(reperes[k], ...q), d = norme(q[0] - p[0], q[1] - p[1]);
      if (!(A.z > 0) || !(B.z > 0) || Math.max(A.z, B.z) > 6 * Math.min(A.z, B.z)) continue;
      const long = Math.hypot(...A.P.map((v, i) => v - B.P[i]));
      out.push({ ...a, p, q, dp: A.dens, dq: B.dens, long, debut: parcouru, nx: -d[1] * gauche, ny: d[0] * gauche }); parcouru += long;
    }
  }
  return out;
}

// Ligne brisée → le moins de droites possible, à « ecart » pixels près
function reduire(l, ecart) {
  if (l.length < 3) return l; const [ax, ay] = l[0], [bx, by] = l[l.length - 1], L = Math.hypot(bx - ax, by - ay) || 1; let pire = 0, ou = 0;
  for (let i = 1; i < l.length - 1; i++) { const d = Math.abs((l[i][0] - ax) * (by - ay) - (l[i][1] - ay) * (bx - ax)) / L; if (d > pire) { pire = d; ou = i; } }
  return pire <= ecart ? [l[0], l[l.length - 1]] : [...reduire(l.slice(0, ou + 1), ecart).slice(0, -1), ...reduire(l.slice(ou), ecart)];
}

// Toit en 3D : type de toit déduit des faces saisies, pente, longueurs (faîtage, arêtiers, noues, rives, égout)
// La vue qu'on tourne au doigt est dans vue3d.js, chargée seulement quand on ouvre le métré.

export const TYPES_TOIT = {
  '2pans': '2 pans (pignons)',
  '4pans': '4 pans (croupes)',
  croupettes: '2 pans avec croupettes',
  L: 'En L ou en T (avec noues)',
  brisis: 'À la Mansart (brisis)',
  appentis: '1 pan (appentis)',
};

export const TYPES_LUCARNE = {
  jacobine: '2 pans (jacobine)',
  capucine: '3 pans, à croupe (capucine)',
  rampante: '1 pan (rampante)',
};

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
const arr = (x) => Math.round(x * 100) / 100;
const fr = (x) => String(arr(x)).replace('.', ',');

// Valeurs proposées tant que rien n'est saisi
export const TOIT_DEFAUT = {
  hauteurEgout: 2.7, debord: 0.3,
  aileLongueur: 3.5, aileLargeur: 5, ailePosition: 'droite',
  rampantBrisis: 2.4, penteBrisis: 70,
  rampantCroupette: 1.5,
  lucarnes: 0, typeLucarne: 'jacobine', largeurLucarne: 1.4,
  cheminees: 0, velux: 0, panneaux: 0,
};

// Propose un toit à partir des faces : { type, longueur, largeur, rampant, supposition }
export function deduireToit(pans) {
  const ok = pans.filter((p) => p.largeurBas > 0 && p.rampant > 0);
  const tri = ok.find((p) => p.forme === 'triangle');
  const trap = ok.find((p) => p.forme === 'trapeze');
  const rect = ok.filter((p) => p.forme === 'rectangle');
  if (trap || tri) {
    const L = trap ? trap.largeurBas : tri.largeurBas * 2;
    let W = tri ? tri.largeurBas : null;
    if (!W && trap.largeurHaut > 0) W = trap.largeurBas - trap.largeurHaut; // croupes à 45° en plan
    const r = trap ? trap.rampant : tri.rampant;
    if (!W) W = 2 * r * Math.cos(rad(40));
    return { type: '4pans', longueur: arr(L), largeur: arr(Math.min(W, L)), rampant: arr(r), supposition: !tri && !(trap?.largeurHaut > 0) };
  }
  if (rect.length) {
    const p = rect[0];
    const deuxPans = rect.length >= 2 || p.double;
    // largeur du pignon inconnue : pente de 40° supposée
    const W = (deuxPans ? 2 : 1) * p.rampant * Math.cos(rad(40));
    return { type: deuxPans ? '2pans' : 'appentis', longueur: arr(p.largeurBas), largeur: arr(W), rampant: arr(p.rampant), supposition: true };
  }
  return { type: '2pans', longueur: 10, largeur: 8, rampant: 5.2, supposition: true };
}

const unite = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
// direction « au-dessus » d'une noue : entre les normales des deux pentes qu'elle relie
const milieu = (n1, n2) => { const a = unite(n1), b = unite(n2); return unite(a.map((x, i) => x + b[i])); };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Géométrie : hauteur, pente, longueurs, faces et arêtes.
// Coins en 3D : x le long de l'égout, y vers le haut (0 = égout), z en profondeur (façade avant à z = largeur).
//   faces  : [{ eave: [A, B], morceaux: [[coins…]…] }], A → B laisse le toit au-dessus
//   aretes : [{ type: faitage | aretier | noue | rive | egout | bris, a, b }]
//   versants : pentes où l'on peut poser lucarnes, Velux et panneaux
export function geometrieToit(saisie) {
  const t = { ...TOIT_DEFAUT };
  for (const k in saisie) if (saisie[k] !== '' && saisie[k] != null) t[k] = saisie[k];
  const L = Number(saisie.longueur), W = Number(saisie.largeur), r = Number(saisie.rampant);
  if (!(L > 0 && W > 0 && r > 0)) return { erreur: 'Saisissez la longueur, la largeur et le rampant.' };
  const faces = [], aretes = [], versants = [];
  const lin = { faitage: 0, aretiers: 0, noues: 0, rivesG: 0, rivesD: 0, egout: 0 };
  const cles = { faitage: 'faitage', aretier: 'aretiers', noue: 'noues', egout: 'egout' };
  const arete = (type, a, b, haut) => {
    if (dist(a, b) < 1e-3) return;
    aretes.push({ type, a, b, haut });
    if (cles[type]) lin[cles[type]] += dist(a, b);
  };
  const face = (eave, ...morceaux) => faces.push({ eave, morceaux });

  let run = t.type === 'appentis' ? W : W / 2; // projection horizontale du rampant
  let runB = 0, hB = 0;
  if (t.type === 'brisis') {
    const p = Number(t.penteBrisis);
    if (!(p >= 45 && p < 89)) return { erreur: 'La pente du brisis doit être entre 45° et 88°.' };
    runB = t.rampantBrisis * Math.cos(rad(p)); hB = t.rampantBrisis * Math.sin(rad(p));
    run -= runB;
    if (run <= 0.2) return { erreur: 'Le brisis est trop long pour cette largeur.' };
  }
  if (r <= run) {
    const quoi = t.type === 'appentis' ? 'la largeur' : t.type === 'brisis' ? 'sa part de la largeur' : 'la moitié de la largeur';
    return { erreur: `Le rampant (${fr(r)} m) doit être plus long que ${quoi} (${fr(run)} m).` };
  }
  const hh = Math.sqrt(r * r - run * run); // hauteur du dernier rampant
  const tan = hh / run;
  const h = hh + hB;
  let hauteur; // hauteur du toit au-dessus de l'égout, en tout point du plan
  let contour; // murs : [x, z, débord côté rive ?]
  const de = Math.max(0, Number(t.debord) || 0), dr = Math.min(de, 0.18);
  const rect = (dx, dz) => [[dx, dz], [L - dx, dz], [L - dx, W - dz], [dx, W - dz]];
  const M = W / 2;

  if (t.type === '4pans') {
    const a = Math.min(W, L) / 2; // retrait des croupes (même pente partout)
    const x0 = a, x1 = L - a;
    const S0 = [x0, h, M], S1 = [x1, h, M];
    face([[L, 0, 0], [0, 0, 0]], [[L, 0, 0], [0, 0, 0], S0, S1]);
    face([[0, 0, W], [L, 0, W]], [[0, 0, W], [L, 0, W], S1, S0]);
    face([[0, 0, 0], [0, 0, W]], [[0, 0, 0], [0, 0, W], S0]);
    face([[L, 0, W], [L, 0, 0]], [[L, 0, W], [L, 0, 0], S1]);
    arete('faitage', S0, S1);
    arete('aretier', [0, 0, 0], S0); arete('aretier', [0, 0, W], S0);
    arete('aretier', [L, 0, 0], S1); arete('aretier', [L, 0, W], S1);
    arete('egout', [0, 0, W], [L, 0, W]); arete('egout', [L, 0, 0], [0, 0, 0]);
    arete('egout', [0, 0, 0], [0, 0, W]); arete('egout', [L, 0, W], [L, 0, 0]);
    hauteur = (x, z) => Math.max(0, Math.min(z * tan, (W - z) * tan, (x * h) / a, ((L - x) * h) / a));
    contour = rect(de, de);
    const libre = (s) => [(s * a) / M, L - (s * a) / M];
    versants.push({ O: [0, 0, W], ex: [1, 0, 0], ez: [0, 0, -1], tan, run, y0: 0, libres: (s) => [libre(s)] });
    versants.push({ O: [L, 0, 0], ex: [-1, 0, 0], ez: [0, 0, 1], tan, run, y0: 0, libres: (s) => [libre(s)] });
  } else if (t.type === 'croupettes') {
    const rc = Number(t.rampantCroupette);
    if (!(rc > 0 && rc < r)) return { erreur: `La croupette doit être plus courte que le rampant (${fr(r)} m).` };
    const c = (rc / r) * run; // avancée de la croupette, en plan
    if (2 * c > L) return { erreur: 'Les croupettes sont trop grandes pour cette longueur.' };
    const hc = h - (rc / r) * h;
    const S0 = [c, h, M], S1 = [L - c, h, M];
    const g = [[0, hc, M - c], [0, hc, M + c]], d = [[L, hc, M - c], [L, hc, M + c]];
    face([[L, 0, 0], [0, 0, 0]], [[L, 0, 0], [0, 0, 0], g[0], S0, S1, d[0]]);
    face([[0, 0, W], [L, 0, W]], [[0, 0, W], [L, 0, W], d[1], S1, S0, g[1]]);
    face([g[0], g[1]], [g[0], g[1], S0]);
    face([d[1], d[0]], [d[1], d[0], S1]);
    arete('faitage', S0, S1);
    for (const p of g) arete('aretier', p, S0);
    for (const p of d) arete('aretier', p, S1);
    arete('rive', [0, 0, 0], g[0]); arete('rive', [0, 0, W], g[1]);
    arete('rive', [L, 0, 0], d[0]); arete('rive', [L, 0, W], d[1]);
    arete('egout', [0, 0, W], [L, 0, W]); arete('egout', [L, 0, 0], [0, 0, 0]);
    arete('egout', g[0], g[1]); arete('egout', d[1], d[0]);
    lin.rivesG = lin.rivesD = 2 * (r - rc);
    hauteur = (x, z) => Math.max(0, Math.min(z * tan, (W - z) * tan, hc + x * tan, hc + (L - x) * tan));
    contour = rect(dr, de);
    const libres = () => [[0, L]];
    versants.push({ O: [0, 0, W], ex: [1, 0, 0], ez: [0, 0, -1], tan, run, y0: 0, libres });
    versants.push({ O: [L, 0, 0], ex: [-1, 0, 0], ez: [0, 0, 1], tan, run, y0: 0, libres });
  } else if (t.type === 'L') {
    const La = Number(t.aileLongueur), Wa = Number(t.aileLargeur);
    if (!(La > 0 && Wa > 0)) return { erreur: "Saisissez la longueur et la largeur de l'aile." };
    if (Wa > W + 0.01) return { erreur: `L'aile (${fr(Wa)} m) ne doit pas être plus large que le corps du toit (${fr(W)} m).` };
    if (Wa > L) return { erreur: "L'aile est plus large que la longueur du toit." };
    const x0 = t.ailePosition === 'gauche' ? 0 : t.ailePosition === 'milieu' ? (L - Wa) / 2 : L - Wa;
    const xm = x0 + Wa / 2, x1 = x0 + Wa, ha = (Wa / 2) * tan, z1 = W + La;
    const N = [xm, ha, W - Wa / 2]; // rencontre du faîtage de l'aile et du versant
    face([[L, 0, 0], [0, 0, 0]], [[L, 0, 0], [0, 0, 0], [0, h, M], [L, h, M]]);
    face([[0, 0, W], [L, 0, W]],
      [[0, 0, W], [x0, 0, W], N, [xm, h, M], [0, h, M]],
      [[x1, 0, W], [L, 0, W], [L, h, M], [xm, h, M], N]);
    face([[x0, 0, W], [x0, 0, z1]], [[x0, 0, W], [x0, 0, z1], [xm, ha, z1], N]);
    face([[x1, 0, z1], [x1, 0, W]], [[x1, 0, z1], [x1, 0, W], N, [xm, ha, z1]]);
    arete('faitage', [0, h, M], [L, h, M]); arete('faitage', N, [xm, ha, z1]);
    arete('noue', [x0, 0, W], N, milieu([0, 1, tan], [-tan, 1, 0])); arete('noue', [x1, 0, W], N, milieu([0, 1, tan], [tan, 1, 0]));
    arete('egout', [0, 0, W], [x0, 0, W]); arete('egout', [x1, 0, W], [L, 0, W]); arete('egout', [L, 0, 0], [0, 0, 0]);
    arete('egout', [x0, 0, W], [x0, 0, z1]); arete('egout', [x1, 0, z1], [x1, 0, W]);
    arete('rive', [0, 0, 0], [0, h, M]); arete('rive', [0, 0, W], [0, h, M]);
    arete('rive', [L, 0, 0], [L, h, M]); arete('rive', [L, 0, W], [L, h, M]);
    arete('rive', [x0, 0, z1], [xm, ha, z1]); arete('rive', [x1, 0, z1], [xm, ha, z1]);
    const ra = (Wa / W) * r;
    lin.rivesG = lin.rivesD = 2 * r + ra;
    hauteur = (x, z) => {
      const corps = z <= W ? Math.min(z, W - z) * tan : -1;
      const aile = x >= x0 && x <= x1 && z >= M ? Math.min(x - x0, x1 - x) * tan : -1;
      return Math.max(0, corps, aile);
    };
    contour = [[dr, de], [L - dr, de]];
    if (x1 < L - 0.01) contour.push([L - dr, W - de], [x1 - de, W - de]);
    else contour.push([L - dr, W]);
    contour.push([x1 - de, z1 - dr], [x0 + de, z1 - dr]);
    if (x0 > 0.01) contour.push([x0 + de, W - de], [dr, W - de]);
    else contour.push([dr, W]);
    const devant = (s) => {
      const g = [0, x0 + Math.min(s, Wa / 2)], d = [x1 - Math.min(s, Wa / 2), L];
      return s >= Wa / 2 ? [[0, L]] : [g, d];
    };
    versants.push({ O: [0, 0, W], ex: [1, 0, 0], ez: [0, 0, -1], tan, run, y0: 0, libres: devant });
    versants.push({ O: [L, 0, 0], ex: [-1, 0, 0], ez: [0, 0, 1], tan, run, y0: 0, libres: () => [[0, L]] });
  } else if (t.type === 'brisis') {
    const zb = runB;
    face([[L, 0, 0], [0, 0, 0]], [[L, 0, 0], [0, 0, 0], [0, hB, zb], [L, hB, zb]]);
    face([[0, 0, W], [L, 0, W]], [[0, 0, W], [L, 0, W], [L, hB, W - zb], [0, hB, W - zb]]);
    face([[L, hB, zb], [0, hB, zb]], [[L, hB, zb], [0, hB, zb], [0, h, M], [L, h, M]]);
    face([[0, hB, W - zb], [L, hB, W - zb]], [[0, hB, W - zb], [L, hB, W - zb], [L, h, M], [0, h, M]]);
    arete('faitage', [0, h, M], [L, h, M]);
    arete('bris', [0, hB, zb], [L, hB, zb]); arete('bris', [0, hB, W - zb], [L, hB, W - zb]);
    arete('egout', [0, 0, W], [L, 0, W]); arete('egout', [L, 0, 0], [0, 0, 0]);
    for (const x of [0, L]) for (const [a, b] of [[0, zb], [W, W - zb]]) {
      arete('rive', [x, 0, a], [x, hB, b]); arete('rive', [x, hB, b], [x, h, M]);
    }
    lin.rivesG = lin.rivesD = 2 * (r + Number(t.rampantBrisis));
    const tb = hB / runB;
    hauteur = (x, z) => { const s = Math.min(z, W - z); return Math.max(0, s < zb ? s * tb : hB + (s - zb) * tan); };
    contour = rect(dr, Math.min(de, zb * 0.6));
    const libres = () => [[0, L]];
    versants.push({ O: [0, 0, W], ex: [1, 0, 0], ez: [0, 0, -1], tan: tb, run: zb, y0: 0, libres, raide: true });
    versants.push({ O: [0, hB, W - zb], ex: [1, 0, 0], ez: [0, 0, -1], tan, run, y0: hB, libres });
    versants.push({ O: [L, 0, 0], ex: [-1, 0, 0], ez: [0, 0, 1], tan: tb, run: zb, y0: 0, libres, raide: true });
    versants.push({ O: [L, hB, zb], ex: [-1, 0, 0], ez: [0, 0, 1], tan, run, y0: hB, libres });
  } else if (t.type === 'appentis') {
    // égout devant (z = W), haut contre le mur (z = 0)
    face([[0, 0, W], [L, 0, W]], [[0, 0, W], [L, 0, W], [L, h, 0], [0, h, 0]]);
    arete('egout', [0, 0, W], [L, 0, W]);
    arete('rive', [0, 0, W], [0, h, 0]); arete('rive', [L, 0, W], [L, h, 0]);
    lin.rivesG = lin.rivesD = r;
    hauteur = (x, z) => Math.max(0, (W - z) * tan);
    contour = [[dr, 0], [L - dr, 0], [L - dr, W - de], [dr, W - de]];
    versants.push({ O: [0, 0, W], ex: [1, 0, 0], ez: [0, 0, -1], tan, run, y0: 0, libres: () => [[0, L]] });
  } else {
    face([[L, 0, 0], [0, 0, 0]], [[L, 0, 0], [0, 0, 0], [0, h, M], [L, h, M]]);
    face([[0, 0, W], [L, 0, W]], [[0, 0, W], [L, 0, W], [L, h, M], [0, h, M]]);
    arete('faitage', [0, h, M], [L, h, M]);
    arete('egout', [0, 0, W], [L, 0, W]); arete('egout', [L, 0, 0], [0, 0, 0]);
    arete('rive', [0, 0, 0], [0, h, M]); arete('rive', [0, 0, W], [0, h, M]);
    arete('rive', [L, 0, 0], [L, h, M]); arete('rive', [L, 0, W], [L, h, M]);
    lin.rivesG = lin.rivesD = 2 * r;
    hauteur = (x, z) => Math.max(0, Math.min(z, W - z) * tan);
    contour = rect(dr, de);
    const libres = () => [[0, L]];
    versants.push({ O: [0, 0, W], ex: [1, 0, 0], ez: [0, 0, -1], tan, run, y0: 0, libres });
    versants.push({ O: [L, 0, 0], ex: [-1, 0, 0], ez: [0, 0, 1], tan, run, y0: 0, libres });
  }

  const surface = faces.reduce((s, f) => s + f.morceaux.reduce((q, m) => q + aire(m), 0), 0);
  const { lucarnes, elements, enTrop } = placer(t, versants);
  for (const l of lucarnes) for (const a of l.aretes) if (cles[a.type] && a.type !== 'egout') lin[cles[a.type]] += dist(a.a, a.b);
  for (const k in lin) lin[k] = arr(lin[k]);
  return {
    L, W, r, h: arr(h), pente: Math.round(deg(Math.atan(tan))), penteBrisis: t.type === 'brisis' ? Math.round(Number(t.penteBrisis)) : null,
    profondeur: t.type === 'L' ? W + Number(t.aileLongueur) : W,
    faces, aretes, versants, hauteur, contour, lucarnes, elements, enTrop,
    hauteurEgout: Math.min(20, Math.max(0.3, Number(t.hauteurEgout) || 2.7)), debord: de,
    lineaires: lin, surface: arr(surface),
  };
}

function aire(pts) {
  let s = 0;
  for (let i = 1; i + 1 < pts.length; i++) {
    const [a, b, c] = [pts[0], pts[i], pts[i + 1]];
    const u = b.map((v, k) => v - a[k]), v = c.map((w, k) => w - a[k]);
    s += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
  }
  return s;
}

const MODULE = { largeur: 1.05, hauteur: 1.75 }; // panneau solaire posé debout
const VELUX = { largeur: 0.78, hauteur: 1.18 };

// Répartit lucarnes, Velux et panneaux sur les versants (devant d'abord), et les cheminées près du faîtage
function placer(t, versants) {
  const lucarnes = [], elements = [];
  const nb = (k) => Math.min(24, Math.max(0, Math.round(Number(t[k]) || 0)));
  const largeurL = Math.min(6, Math.max(0.6, Number(t.largeurLucarne) || 1.4));
  // une travée = un objet à poser sur un versant : largeur occupée, distance à l'égout, façon de le poser
  let aPoser = [];
  for (let i = 0; i < nb('lucarnes'); i++) aPoser.push({ genre: 'lucarne', largeur: largeurL + 0.5 });
  const np = nb('panneaux');
  for (let i = 0; i < nb('velux'); i++) aPoser.push({ genre: 'velux', largeur: VELUX.largeur + 0.5 });
  if (np) aPoser.push({ genre: 'panneaux', nombre: np });
  // on alterne lucarnes et Velux pour un toit équilibré
  const lu = aPoser.filter((o) => o.genre === 'lucarne'), ve = aPoser.filter((o) => o.genre === 'velux');
  const melange = [];
  const total = lu.length + ve.length;
  let il = 0, iv = 0;
  for (let i = 0; i < total; i++) melange.push(iv < ve.length && (il >= lu.length || (iv + 0.5) / ve.length < (il + 0.5) / lu.length) ? ve[iv++] : lu[il++]);
  aPoser = [...aPoser.filter((o) => o.genre === 'panneaux'), ...melange];

  const occupes = new Map(versants.map((v) => [v, []]));
  for (const v of versants) {
    if (!aPoser.length) break;
    const cos = 1 / Math.hypot(1, v.tan);
    const rampant = v.run / cos;
    const ici = [];
    for (const o of aPoser) {
      if (o.genre === 'lucarne' && (versants.some((w) => w.raide) && !v.raide)) continue; // Mansart : lucarnes dans le brisis
      if (o.genre !== 'lucarne' && v.raide) continue;
      if (o.genre === 'panneaux') {
        const rangees = Math.max(0, Math.min(3, Math.floor((rampant - 0.8) / (MODULE.hauteur + 0.02))));
        if (!rangees) continue;
        o.rangees = Math.min(rangees, o.nombre > 3 ? 2 : 1);
        o.colonnes = Math.ceil(o.nombre / o.rangees);
        o.largeur = o.colonnes * MODULE.largeur + 0.5;
      }
      ici.push(o);
    }
    // place disponible au tiers de la pente
    const zones = v.libres(v.run * 0.5).map(([a, b]) => [a + 0.35, b - 0.35]).filter(([a, b]) => b - a > 0.8);
    const poses = zones.map(() => []);
    const reste = zones.map(([a, b]) => b - a);
    for (const o of ici) {
      const k = reste.indexOf(Math.max(...reste));
      if (k < 0 || reste[k] < o.largeur) continue;
      reste[k] -= o.largeur; poses[k].push(o);
      aPoser.splice(aPoser.indexOf(o), 1);
    }
    zones.forEach(([a], k) => {
      const jeu = reste[k] / (poses[k].length + 1);
      let u = a + jeu;
      for (const o of poses[k]) {
        const c = u + o.largeur / 2;
        occupes.get(v).push([u, u + o.largeur]);
        if (o.genre === 'lucarne') { const l = lucarne(v, c, largeurL, t.typeLucarne); if (l) lucarnes.push(l); }
        else if (o.genre === 'velux') {
          const bas = Math.max(0.5, rampant * 0.5 - VELUX.hauteur / 2);
          elements.push({ genre: 'velux', versant: v, u0: c - VELUX.largeur / 2, u1: c + VELUX.largeur / 2, r0: bas, r1: bas + Math.min(VELUX.hauteur, rampant - bas - 0.3) });
        } else {
          const hTot = o.rangees * MODULE.hauteur, bas = Math.max(0.35, (rampant - hTot) * 0.55);
          for (let i = 0; i < o.nombre; i++) {
            const col = i % o.colonnes, lig = Math.floor(i / o.colonnes);
            const x = c - (o.colonnes * MODULE.largeur) / 2 + col * MODULE.largeur;
            const y = bas + (o.rangees - 1 - lig) * MODULE.hauteur;
            elements.push({ genre: 'panneau', versant: v, u0: x + 0.01, u1: x + MODULE.largeur - 0.01, r0: y + 0.01, r1: y + MODULE.hauteur - 0.01 });
          }
        }
        u += o.largeur + jeu;
      }
    });
  }
  // cheminées : près du faîtage, là où rien ne gêne
  const nc = Math.min(4, nb('cheminees'));
  const haut = versants.filter((v) => !v.raide)[0];
  if (nc && haut) {
    const zones = haut.libres(haut.run * 0.85);
    const a = zones[0][0], b = zones[zones.length - 1][1];
    const parts = nc === 1 ? [0.8] : Array.from({ length: nc }, (_, i) => 0.18 + (0.64 * i) / (nc - 1));
    for (const p of parts) elements.push({ genre: 'cheminee', versant: haut, u: a + (b - a) * p, s: Math.max(0.4, haut.run - 0.75) });
  }
  return { lucarnes, elements, enTrop: aPoser.reduce((s, o) => s + (o.nombre || 1), 0) };
}

// Une lucarne : façade droite posée sur le versant, joues, petit toit. Repère : u le long de l'égout, s vers le faîtage (à plat).
function lucarne(v, uc, largeur, type) {
  const P = (u, y, s) => [v.O[0] + v.ex[0] * u + v.ez[0] * s, v.O[1] + y, v.O[2] + v.ex[2] * u + v.ez[2] * s];
  const hMax = v.run * v.tan;
  const w = largeur / 2, o = 0.14;
  const tl = type === 'rampante' ? Math.min(v.tan * 0.45, 0.36) : Math.min(v.tan, 1);
  const s0 = v.raide ? v.run * 0.12 : Math.max(0.35, v.run * 0.16); // retrait de la façade
  // hauteur de façade : 1,25 m si le versant le permet
  const place = type === 'rampante' ? 0.3 : (w + o) * tl + 0.1;
  const facade = Math.min(1.25, hMax - s0 * v.tan - place);
  if (facade < 0.45) return null;
  const y0 = s0 * v.tan, ye = y0 + facade; // appui et haut de la façade
  const faces = [], aretes = [];
  const versant = (y) => y / v.tan; // s où le versant atteint la hauteur y
  if (type === 'rampante') {
    const yb = ye - o * tl; // égout de la lucarne
    const sf = (ye - s0 * tl) / (v.tan - tl);
    const yf = sf * v.tan;
    const g = uc - w - o, d = uc + w + o;
    faces.push({ eave: [P(g, yb, s0 - o), P(d, yb, s0 - o)], morceaux: [[P(g, yb, s0 - o), P(d, yb, s0 - o), P(d, yf, sf), P(g, yf, sf)]] });
    aretes.push({ type: 'egout', a: P(g, yb, s0 - o), b: P(d, yb, s0 - o) });
    aretes.push({ type: 'rive', a: P(g, yb, s0 - o), b: P(g, yf, sf) }, { type: 'rive', a: P(d, yb, s0 - o), b: P(d, yf, sf) });
    return { faces, aretes, murs: { P, uc, w, s0, y0, ye, fond: sf, haut: (s) => ye + (s - s0) * tl, versant: v }, type };
  }
  const yb = ye - o * tl, yh = yb + (w + o) * tl; // égout et faîtage de la lucarne
  const sa = s0 - o, g = uc - w - o, d = uc + w + o;
  const sg = versant(yb), sh = versant(yh);
  const croupe = type === 'capucine';
  const debut = croupe ? Math.min(sa + (w + o), sh - 0.05) : sa;
  const H0 = P(uc, yh, debut), H1 = P(uc, yh, sh);
  const haut = (k) => milieu([-v.ez[0] * v.tan, 1, -v.ez[2] * v.tan], [k * tl * v.ex[0], 1, k * tl * v.ex[2]]);
  faces.push({ eave: [P(g, yb, sg), P(g, yb, sa)], morceaux: [[P(g, yb, sg), P(g, yb, sa), H0, H1]] });
  faces.push({ eave: [P(d, yb, sa), P(d, yb, sg)], morceaux: [[P(d, yb, sa), P(d, yb, sg), H1, H0]] });
  aretes.push({ type: 'faitage', a: H0, b: H1 }, { type: 'noue', a: P(g, yb, sg), b: H1, haut: haut(-1) }, { type: 'noue', a: P(d, yb, sg), b: H1, haut: haut(1) });
  aretes.push({ type: 'egout', a: P(g, yb, sg), b: P(g, yb, sa) }, { type: 'egout', a: P(d, yb, sa), b: P(d, yb, sg) });
  if (croupe) {
    faces.push({ eave: [P(g, yb, sa), P(d, yb, sa)], morceaux: [[P(g, yb, sa), P(d, yb, sa), H0]] });
    aretes.push({ type: 'aretier', a: P(g, yb, sa), b: H0 }, { type: 'aretier', a: P(d, yb, sa), b: H0 }, { type: 'egout', a: P(g, yb, sa), b: P(d, yb, sa) });
  } else {
    aretes.push({ type: 'rive', a: P(g, yb, sa), b: H0 }, { type: 'rive', a: P(d, yb, sa), b: H0 });
  }
  return { faces, aretes, murs: { P, uc, w, s0, y0, ye, yh: croupe ? null : yh - o * tl, fond: sg, haut: () => ye, versant: v }, type };
}

// Pente mini de la fiche (« 31 ° ») en nombre
export const penteMini = (tuile) => {
  const m = String(tuile?.pente || '').match(/(\d+(?:[.,]\d+)?)/);
  return m ? Number(m[1].replace(',', '.')) : null;
};

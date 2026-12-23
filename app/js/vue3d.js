// Vue 3D du toit : maison entière avec les tuiles posées rang par rang, qu'on tourne au doigt (three.js).
import { chargerTexture } from './render.js';

let T = null;
const Y = [0, 1, 0];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norme = (a) => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };

const COULEURS = {
  crepi: 0xf1e8d8, soubassement: 0xbdb2a2, bois: 0xe9e4da, sousface: 0xd8cfc0, zinc: 0x9aa3a8, vitre: 0x33424f,
  volet: 0x71858c, porte: 0x5a4a3e, brique: 0xa8553d, aluminium: 0x3b4146,
};

// Coupe un polygone convexe (points [u, v]) par la bande v0 ≤ v ≤ v1
function bande(poly, v0, v1) {
  const couper = (pts, dedans, inter) => {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const da = dedans(a), db = dedans(b);
      if (da) out.push(a);
      if (da !== db) out.push(inter(a, b));
    }
    return out;
  };
  const a = (v) => (p, q) => { const t = (v - p[1]) / (q[1] - p[1]); return [p[0] + (q[0] - p[0]) * t, v]; };
  let p = couper(poly, (x) => x[1] >= v0 - 1e-7, a(v0));
  if (p.length > 2) p = couper(p, (x) => x[1] <= v1 + 1e-7, a(v1));
  return p.length > 2 ? p : null;
}

// Empile des triangles, puis en fait une seule géométrie
class Tas {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; }
  poly(pts, n, uv, c = 1) {
    const g = cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]));
    n ||= norme(g);
    // sens de parcours accordé à la normale (sinon l'éclairage est inversé)
    if (dot(g, n) < 0) { pts = [...pts].reverse(); uv &&= [...uv].reverse(); }
    for (let i = 1; i + 1 < pts.length; i++) for (const k of [0, i, i + 1]) {
      this.pos.push(...pts[k]); this.nor.push(...n); this.col.push(c, c, c);
      this.uv.push(...(uv ? uv[k] : [0, 0]));
    }
  }
  // boîte : 8 coins à partir d'un repère (origine, 3 axes unitaires, 3 longueurs)
  boite(O, ax, ay, az, lx, ly, lz, c = 1) {
    const p = (i, j, k) => add(add(add(O, ax, i * lx), ay, j * ly), az, k * lz);
    const f = (a, b, cc, d, n) => this.poly([a, b, cc, d], n, [[0, 0], [1, 0], [1, 1], [0, 1]], c);
    const neg = (v) => v.map((x) => -x);
    f(p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1), az); f(p(1, 0, 0), p(0, 0, 0), p(0, 1, 0), p(1, 1, 0), neg(az));
    f(p(1, 0, 1), p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), ax); f(p(0, 0, 0), p(0, 0, 1), p(0, 1, 1), p(0, 1, 0), neg(ax));
    f(p(0, 1, 1), p(1, 1, 1), p(1, 1, 0), p(0, 1, 0), ay); f(p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1), neg(ay));
  }
  mesh(mat, ombre = true) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new T.Float32BufferAttribute(this.col, 3));
    const m = new T.Mesh(g, mat);
    m.castShadow = ombre; m.receiveShadow = true;
    return m;
  }
}

// Une seule teinte par toit (choix de Gabriel) : la photo fabricant mélange des tuiles plus claires, plus grises ou
// plus rouges ; on ramène chaque tuile à la couleur moyenne en gardant son dessin (ombres, joints, ondes).
function uneSeuleTeinte(img, meta) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const cx = c.getContext('2d', { willReadFrequently: true });
  cx.drawImage(img, 0, 0);
  const W = c.width, im = cx.getImageData(0, 0, W, c.height), d = im.data;
  const plate = (meta.mode || 'plate') === 'plate';
  // couleur moyenne de chaque colonne de chaque rang
  const rangs = meta.rows.map((row) => {
    const y0 = Math.max(0, Math.round(row.y0)), y1 = Math.min(c.height, Math.round(row.y1));
    const col = new Float64Array(W * 3);
    for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 3; k++) col[x * 3 + k] += d[(y * W + x) * 4 + k] / (y1 - y0);
    return { y0, y1, col, j: row.joints };
  });
  const moy = [0, 0, 0];
  let n = 0;
  for (const { col, j } of rangs) for (let x = Math.max(0, Math.round(j[0])); x < Math.min(W, j[j.length - 1]); x++) { n++; for (let k = 0; k < 3; k++) moy[k] += col[x * 3 + k]; }
  if (!n) return img;
  for (let k = 0; k < 3; k++) moy[k] /= n;
  for (const { y0, y1, col, j } of rangs) {
    const gain = new Float64Array(W * 3).fill(1);
    const poser = (a, b, xa, xb) => {
      // moyenne sur [a, b[, appliquée aux colonnes [xa, xb[
      for (let k = 0; k < 3; k++) {
        let m = 0;
        for (let x = a; x < b; x++) m += col[x * 3 + k];
        const g = Math.min(2.2, Math.max(0.45, moy[k] / (m / (b - a) || 1)));
        for (let x = xa; x < xb; x++) gain[x * 3 + k] = g;
      }
    };
    if (plate) {
      // joints pas toujours tous repérés : moyenne glissante d'environ une demi-tuile
      const r = Math.max(2, Math.round(meta.tileW * 0.25));
      for (let x = 0; x < W; x++) poser(Math.max(0, x - r), Math.min(W, x + r + 1), x, x + 1);
    } else {
      for (let i = 0; i + 1 < j.length; i++) {
        const a = Math.max(0, Math.round(j[i])), b = Math.min(W, Math.round(j[i + 1]));
        if (b > a) poser(a, b, a, b);
      }
    }
    for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 3; k++) d[(y * W + x) * 4 + k] *= gain[x * 3 + k];
  }
  cx.putImageData(im, 0, 0);
  return c;
}

// Texture propre pour la 3D : un nombre entier de tuiles en largeur, une bande par rang, joints alignés
const TUILES = 4;
async function textureTuile(id) {
  const meta = await chargerTexture(id);
  const src = uneSeuleTeinte(meta.img, meta), rows = meta.rows.slice(0, 4), px = 128;
  const hRang = rows.map((r) => Math.max(16, Math.round((r.y1 - r.y0) * (px / meta.tileW))));
  const c = document.createElement('canvas');
  c.width = TUILES * px; c.height = hRang.reduce((a, b) => a + b, 0);
  const cx = c.getContext('2d', { willReadFrequently: true });
  cx.imageSmoothingQuality = 'high';
  const bandes = [];
  let y = 0;
  rows.forEach((r, i) => {
    const j = r.joints, larg = j[j.length - 1] - j[0];
    const n = Math.max(1, Math.min(TUILES, Math.round(larg / meta.tileW)));
    for (let k = 0; k < TUILES; k += n) {
      const nn = Math.min(n, TUILES - k);
      cx.drawImage(src, j[0], r.y0, (larg * nn) / n, r.y1 - r.y0, k * px, y, nn * px, hRang[i]);
    }
    // joint entre deux tuiles, un peu marqué pour rester lisible de loin
    cx.fillStyle = 'rgba(20,12,8,.3)';
    for (let k = 0; k < TUILES; k++) cx.fillRect(k * px, y, 4, hRang[i]);
    bandes.push([1 - (y + hRang[i]) / c.height, 1 - y / c.height]);
    y += hRang[i];
  });
  const d = cx.getImageData(0, 0, c.width, c.height).data;
  const moy = [0, 0, 0];
  for (let i = 0; i < d.length; i += 16) for (let k = 0; k < 3; k++) moy[k] += d[i + k];
  const n = d.length / 16;
  const t = new T.CanvasTexture(c);
  t.wrapS = T.RepeatWrapping;
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 16;
  return { texture: t, bandes, mode: meta.mode || 'plate', couleur: new T.Color().setRGB(moy[0] / n / 255, moy[1] / n / 255, moy[2] / n / 255, T.SRGBColorSpace) };
}

function dessin(w, h, f) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  f(c.getContext('2d'));
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}

export class Vue3D {
  constructor(conteneur) {
    this.el = conteneur;
    this.pret = this.init();
  }

  async init() {
    T ||= await import('../vendor/three/three.min.js');
    this.renderer = new T.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.el.appendChild(this.renderer.domElement);
    this.scene = new T.Scene();
    const horizon = 0xe4ebe9;
    this.scene.fog = new T.Fog(horizon, 30, 120);
    this.ciel = new T.Mesh(new T.SphereGeometry(1, 24, 16), new T.MeshBasicMaterial({
      side: T.BackSide, fog: false, depthWrite: false,
      map: dessin(4, 256, (x) => {
        const g = x.createLinearGradient(0, 0, 0, 256);
        g.addColorStop(0, '#7fb0dc'); g.addColorStop(0.36, '#b9d4ea'); g.addColorStop(0.49, '#e4ebe9'); g.addColorStop(1, '#e4ebe9');
        x.fillStyle = g; x.fillRect(0, 0, 4, 256);
      }),
    }));
    this.ciel.renderOrder = -1;
    this.scene.add(this.ciel);
    this.camera = new T.PerspectiveCamera(32, 1, 0.5, 1200);
    this.scene.add(new T.HemisphereLight(0xffffff, 0xb9b29a, 1.55));
    this.soleil = new T.DirectionalLight(0xfff3df, 2.35);
    this.soleil.castShadow = true;
    this.soleil.shadow.mapSize.set(2048, 2048);
    this.soleil.shadow.bias = -0.0006;
    this.soleil.shadow.normalBias = 0.03;
    this.scene.add(this.soleil, this.soleil.target);
    this.controls = new T.OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.addEventListener('change', () => this.dessiner());
    this.groupe = new T.Group();
    this.scene.add(this.groupe);
    new ResizeObserver(() => this.taille()).observe(this.el);
    this.taille();
    const boucle = () => {
      if (this.el.offsetParent !== null || this.el.classList.contains('plein')) this.controls.update();
      requestAnimationFrame(boucle);
    };
    requestAnimationFrame(boucle);
  }

  taille() {
    if (!this.renderer) return;
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.cadre) this.cadrer(this.angle || 'trois-quarts', true);
    this.dessiner();
  }

  dessiner() {
    if (!this.renderer) return;
    this.ciel.position.copy(this.camera.position);
    this.renderer.render(this.scene, this.camera);
  }

  vider() {
    this.groupe.traverse((o) => { o.geometry?.dispose(); if (o.isInstancedMesh) o.dispose(); });
    this.groupe.clear();
  }

  // geo : sortie de geometrieToit ; tuile : { colorisId, pureau (m), largeurUtile (m) }
  async afficher(geo, tuile) {
    const tour = (this.tour = (this.tour || 0) + 1);
    await this.pret;
    if (!geo || geo.erreur) { this.vider(); this.dessiner(); return; }
    let tex = null;
    if (tuile?.colorisId) {
      if (this.texId !== tuile.colorisId) {
        this.tex?.texture.dispose();
        try { this.tex = await textureTuile(tuile.colorisId); this.texId = tuile.colorisId; } catch { this.tex = null; this.texId = null; }
        this.matTuile = null;
      }
      tex = this.tex;
    }
    if (tour !== this.tour) return; // une saisie plus récente a pris le relais
    this.vider();
    this.construire(geo, tuile || {}, tex);
    const taille = Math.max(geo.L, geo.profondeur);
    const cle = `${geo.L}|${geo.profondeur}|${geo.h}|${geo.hauteurEgout}`;
    this.cadre = { cible: [geo.L / 2, (geo.hauteurEgout + geo.h) * 0.5, geo.profondeur / 2], L: geo.L, P: geo.profondeur, H: geo.hauteurEgout + geo.h };
    const s = this.soleil, [cx, , cz] = this.cadre.cible, R = Math.hypot(taille, geo.hauteurEgout + geo.h) * 0.95;
    s.target.position.set(cx, 0, cz);
    s.position.set(cx - R * 1.35, R * 1.7, cz + R * 1.0);
    Object.assign(s.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 0.1, far: R * 5 });
    s.shadow.camera.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = true;
    if (cle !== this.cle) { this.cle = cle; this.cadrer(this.angle || 'trois-quarts'); }
    this.dessiner();
  }

  // Place la caméra pour voir toute la maison
  cadrer(angle) {
    if (!this.cadre) return;
    this.angle = angle;
    const { cible, L, P, H } = this.cadre;
    const dir = { 'trois-quarts': [-0.6, 0.44, 1], face: [0, 0.38, 1], cote: [-1, 0.3, 0.02], dessus: [0, 1, 0.02] }[angle] || [-0.6, 0.44, 1];
    const d = norme(dir);
    // distance : les 8 coins de la maison doivent tenir dans l'image
    const droite = norme(cross(Y, d)), haut = cross(d, droite);
    const tv = Math.tan((this.camera.fov * Math.PI) / 360) * 0.92, thz = tv * this.camera.aspect;
    let dist = 1;
    for (const x of [0, L]) for (const y of [0, H]) for (const z of [0, P]) {
      const v = sub([x, y, z], cible), prof = dot(v, d);
      dist = Math.max(dist, prof + Math.abs(dot(v, droite)) / thz, prof + Math.abs(dot(v, haut)) / tv);
    }
    this.controls.target.set(...cible);
    this.controls.minDistance = dist * 0.25; this.controls.maxDistance = dist * 2.2;
    this.camera.position.set(...add(cible, d, dist));
    this.controls.update();
    this.dessiner();
  }

  construire(geo, tuile, tex) {
    const g = this.groupe, mur = geo.hauteurEgout;
    const std = (o) => new T.MeshStandardMaterial({ roughness: 0.9, metalness: 0, side: T.DoubleSide, vertexColors: true, ...o });
    const m = (this.mats ||= {
      crepi: std({ color: COULEURS.crepi }), soubassement: std({ color: COULEURS.soubassement }), bois: std({ color: COULEURS.bois }),
      sousface: std({ color: COULEURS.sousface }), zinc: std({ color: COULEURS.zinc, roughness: 0.45, metalness: 0.35 }),
      vitre: std({ color: COULEURS.vitre, roughness: 0.15 }), volet: std({ color: COULEURS.volet }), porte: std({ color: COULEURS.porte }),
      alu: std({ color: COULEURS.aluminium, roughness: 0.5 }),
      solaire: std({
        roughness: 0.25,
        map: dessin(96, 160, (x) => {
          x.fillStyle = '#c9ced2'; x.fillRect(0, 0, 96, 160); x.fillStyle = '#16202c'; x.fillRect(2, 2, 92, 156);
          x.strokeStyle = '#33475c'; x.lineWidth = 1;
          for (let i = 1; i < 6; i++) { x.beginPath(); x.moveTo(2 + i * 15.3, 2); x.lineTo(2 + i * 15.3, 158); x.stroke(); }
          for (let i = 1; i < 10; i++) { x.beginPath(); x.moveTo(2, 2 + i * 15.6); x.lineTo(94, 2 + i * 15.6); x.stroke(); }
        }),
      }),
      brique: std({
        map: (() => {
          const t = dessin(128, 128, (x) => {
            x.fillStyle = '#c9b8a5'; x.fillRect(0, 0, 128, 128);
            const tons = ['#a8553d', '#9c4b35', '#b36248', '#a04f3a'];
            for (let j = 0; j < 8; j++) for (let i = -1; i < 4; i++) { x.fillStyle = tons[(i * 5 + j * 3 + 20) % 4]; x.fillRect(i * 32 + (j % 2) * 16 + 1, j * 16 + 1, 30, 14); }
          });
          t.wrapS = t.wrapT = T.RepeatWrapping;
          return t;
        })(),
      }),
    });
    const teinte = tex ? tex.couleur : new T.Color(0xb4553a);
    this.matTuile ||= tex ? std({ map: tex.texture, roughness: 0.82 }) : std({ color: 0xb4553a });
    const matFaitiere = std({ color: teinte, roughness: 0.8 });
    const matRive = matFaitiere;
    const lever = (p, k = 0) => [p[0], p[1] + mur + k, p[2]];

    // ---------- tuiles, rang par rang ----------
    const pureau = tuile.pureau || 0.35, lu = tuile.largeurUtile || 0.25;
    const saillie = pureau < 0.2 ? 0.02 : 0.032; // nez de la tuile au-dessus du rang du bas
    const tuiles = new Tas(), sous = new Tas();
    const poser = (f, epaisseur) => {
      const A = lever(f.eave[0]), ex = norme(sub(f.eave[1], f.eave[0]));
      const tous = f.morceaux.flat().map((p) => lever(p));
      const loin = tous.reduce((a, p) => { const d = sub(p, A), v = Math.hypot(...sub(d, ex.map((e) => e * dot(d, ex)))); return v > a.v ? { v, p } : a; }, { v: 0 });
      const d0 = sub(loin.p, A), ey = norme(sub(d0, ex.map((e) => e * dot(d0, ex))));
      let n = cross(ex, ey);
      if (n[1] < 0) n = n.map((x) => -x);
      const rangs = Math.ceil(loin.v / pureau - 1e-6);
      for (const mo of f.morceaux) {
        const plan = mo.map((p) => { const d = sub(lever(p), A); return [dot(d, ex), dot(d, ey)]; });
        for (let r = 0; r < rangs; r++) {
          const v0 = r * pureau, v1 = v0 + pureau;
          const q = bande(plan, v0, v1);
          if (!q) continue;
          const b = tex ? tex.bandes[r % tex.bandes.length] : [0, 1];
          const decale = tex && tex.mode !== 'droit' ? (r % 2) * 0.5 + (tex.mode === 'plate' ? ((r * 7) % 4) : 0) : 0;
          const pose = ([u, v]) => add(add(add(A, ex, u), ey, v), n, 0.012 + saillie * (1 - (v - v0) / pureau));
          const uv = q.map(([u, v]) => [(u / lu + decale) / TUILES, b[0] + (b[1] - b[0]) * Math.min(1, (v - v0) / pureau)]);
          const incl = norme(add(n, ey, saillie / pureau));
          tuiles.poly(q.map(pose), incl, uv);
          // nez du rang : petite tranche verticale, plus sombre
          const bas = q.filter((p) => Math.abs(p[1] - v0) < 1e-5).map((p) => p[0]);
          if (bas.length > 1) {
            const u0 = Math.min(...bas), u1 = Math.max(...bas);
            const P = (u, k) => add(add(add(A, ex, u), ey, v0), n, k);
            const t = b[0] + (b[1] - b[0]) * 0.12;
            tuiles.poly([P(u0, 0), P(u1, 0), P(u1, 0.012 + saillie), P(u0, 0.012 + saillie)], ey.map((x) => -x), [[(u0 / lu + decale) / TUILES, t], [(u1 / lu + decale) / TUILES, t], [(u1 / lu + decale) / TUILES, t], [(u0 / lu + decale) / TUILES, t]], 0.5);
          }
        }
        sous.poly(mo.map((p) => lever(p, -epaisseur)), [0, -1, 0]);
      }
    };
    for (const f of geo.faces) poser(f, 0.2);
    for (const l of geo.lucarnes) for (const f of l.faces) poser(f, 0.1);
    g.add(tuiles.mesh(this.matTuile), sous.mesh(m.sousface));

    // ---------- arêtes : faîtières, arêtiers, noues, rives, gouttières ----------
    const bandeaux = new Tas(), rives = new Tas(), zinc = new Tas();
    const poses = []; // demi-cylindres : { a, b, r, long, couleur }
    const traiter = (e, petit) => {
      const a = lever(e.a), b = lever(e.b), axe = norme(sub(b, a)), long = Math.hypot(...sub(b, a));
      const haut = e.haut || norme(sub(Y, axe.map((v) => v * axe[1]))), lat = cross(axe, haut);
      if (e.type === 'faitage' || e.type === 'aretier') {
        const montant = b[1] >= a[1];
        poses.push({ a: add(montant ? a : b, haut, petit ? 0.0 : 0.01), axe: montant ? axe : axe.map((v) => -v), long, r: petit ? 0.085 : 0.125, haut });
      } else if (e.type === 'bris') {
        zinc.boite(add(add(a, lat, -0.07), haut, 0.0), axe, haut, lat, long, 0.07, 0.14);
      } else if (e.type === 'noue') {
        const l = petit ? 0.07 : 0.13;
        zinc.boite(add(add(a, lat, -l), haut, petit ? 0.09 : 0.085), axe, haut, lat, long, 0.012, 2 * l);
      } else if (e.type === 'rive') {
        // rive à rabat : une pièce par rang, qui coiffe le bord et descend sur le côté
        const n = Math.max(1, Math.round(long / Math.max(pureau, 0.2))), pas = long / n, ep = petit ? 0.12 : 0.2;
        const cote = Math.abs(axe[0]) > 0.99 ? 0 : 1;
        for (let i = 0; i < n; i++) {
          const montant = b[1] >= a[1], o = montant ? add(a, axe, i * pas) : add(b, axe, -i * pas), ax = montant ? axe : axe.map((v) => -v);
          const nz = norme(sub(Y, ax.map((v) => v * ax[1]))), l2 = cross(ax, nz);
          rives.boite(add(add(o, l2, -0.045), nz, -ep), ax, nz, l2, pas * 0.985, ep + 0.05 + 0.012 * cote, 0.09, 0.93 + 0.07 * (i % 2));
        }
      } else if (e.type === 'egout') {
        const ep = petit ? 0.1 : 0.2;
        bandeaux.poly([add(a, Y, -ep), add(b, Y, -ep), b, a], null, null);
      }
    };
    for (const e of geo.aretes) traiter(e, false);
    for (const l of geo.lucarnes) for (const e of l.aretes) traiter(e, true);
    g.add(bandeaux.mesh(m.bois), rives.mesh(matRive), zinc.mesh(m.zinc));
    this.faitieres(poses, matFaitiere);
    this.gouttieres(geo, mur, m.zinc);

    this.murs(geo, mur, m);
    for (const l of geo.lucarnes) this.murLucarne(l, mur, m);
    this.accessoires(geo, mur, m);
    this.sol(geo);
  }

  faitieres(poses, mat) {
    const PAS = 0.38;
    const total = poses.reduce((s, p) => s + Math.max(1, Math.round(p.long / PAS)), 0);
    if (!total) return;
    // demi-rond légèrement conique, dont le gros bout recouvre le petit bout du suivant
    const geo = new T.CylinderGeometry(0.86, 1, 1, 10, 1, true, -Math.PI / 2, Math.PI);
    const inst = new T.InstancedMesh(geo, mat, total);
    const noir = new Float32Array(geo.attributes.position.count * 3).fill(1);
    geo.setAttribute('color', new T.Float32BufferAttribute(noir, 3));
    inst.castShadow = inst.receiveShadow = true;
    const M = new T.Matrix4();
    let i = 0;
    for (const p of poses) {
      const n = Math.max(1, Math.round(p.long / PAS)), pas = p.long / n, lat = cross(p.axe, p.haut);
      for (let k = 0; k < n; k++, i++) {
        const c = add(p.a, p.axe, (k + 0.5) * pas);
        const L = pas * 1.1, r = p.r;
        // colonnes : x = latéral, y = axe, z = haut
        M.set(lat[0] * r, p.axe[0] * L, p.haut[0] * r * 0.92, c[0], lat[1] * r, p.axe[1] * L, p.haut[1] * r * 0.92, c[1],
          lat[2] * r, p.axe[2] * L, p.haut[2] * r * 0.92, c[2], 0, 0, 0, 1);
        inst.setMatrixAt(i, M);
      }
    }
    this.groupe.add(inst);
  }

  cylindre(a, b, r, mat, demi = false) {
    const long = Math.hypot(...sub(b, a));
    if (long < 0.02) return;
    const axe = norme(sub(b, a));
    const geo = demi ? new T.CylinderGeometry(r, r, long, 12, 1, true, Math.PI / 2, Math.PI) : new T.CylinderGeometry(r, r, long, 12, 1, false);
    geo.setAttribute('color', new T.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 3).fill(1), 3));
    const h = Math.abs(axe[1]) > 0.99 ? [1, 0, 0] : norme(sub(Y, axe.map((v) => v * axe[1])));
    const lat = cross(axe, h);
    const M = new T.Matrix4().set(lat[0], axe[0], h[0], 0, lat[1], axe[1], h[1], 0, lat[2], axe[2], h[2], 0, 0, 0, 0, 1);
    const o = new T.Mesh(geo, mat);
    M.setPosition(...add(a, axe, long / 2));
    o.applyMatrix4(M);
    o.castShadow = o.receiveShadow = true;
    this.groupe.add(o);
  }

  gouttieres(geo, mur, zinc) {
    const r = 0.085;
    for (const e of geo.aretes) {
      if (e.type !== 'egout' || e.a[1] > 0.01) continue;
      const axe = norme(sub(e.b, e.a));
      // vers l'extérieur du toit : à droite du sens de parcours (le toit est à gauche)
      const dehors = [-axe[2], 0, axe[0]];
      const long = Math.hypot(...sub(e.b, e.a));
      if (long < 0.3) continue;
      const a = [e.a[0] + dehors[0] * r, mur - 0.03, e.a[2] + dehors[2] * r], b = [e.b[0] + dehors[0] * r, mur - 0.03, e.b[2] + dehors[2] * r];
      this.cylindre(a, b, r, zinc, true);
      // une descente au bout de chaque gouttière de plus de 3 m
      if (long > 3) {
        const p = add(e.b, axe, -0.32), d = geo.debord || 0.05;
        const mural = [p[0] - dehors[0] * (d - 0.07), 0, p[2] - dehors[2] * (d - 0.07)];
        if (d > 0.12) this.cylindre([p[0] + dehors[0] * r, mur - 0.1, p[2] + dehors[2] * r], [mural[0], mur - 0.42, mural[2]], 0.045, zinc);
        this.cylindre([mural[0], 0, mural[2]], [mural[0], mur - (d > 0.12 ? 0.4 : 0.1), mural[2]], 0.045, zinc);
      }
    }
  }

  murs(geo, mur, m) {
    const c = geo.contour, crepi = new Tas(), bas = new Tas(), blanc = new Tas(), vitre = new Tas(), volet = new Tas(), porte = new Tas();
    let porteFaite = false;
    // façades de devant d'abord, pour y mettre la porte
    const cotes = c.map((a, i) => ({ a, b: c[(i + 1) % c.length] })).map((s) => ({ ...s, l: Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) })).filter((s) => s.l > 0.05);
    const devant = cotes.filter((s) => (s.a[0] - s.b[0]) / s.l > 0.9).sort((p, q) => q.l - p.l)[0];
    for (const s of cotes) {
      const ax = [(s.b[0] - s.a[0]) / s.l, 0, (s.b[1] - s.a[1]) / s.l];
      const n = [ax[2], 0, -ax[0]]; // vers l'extérieur
      const P = (u, y, k = 0) => [s.a[0] + ax[0] * u + n[0] * k, y, s.a[1] + ax[2] * u + n[2] * k];
      const N = Math.max(2, Math.ceil(s.l / 0.08));
      const top = [];
      for (let i = 0; i <= N; i++) { const p = P((s.l * i) / N, 0); top.push(mur + geo.hauteur(p[0], p[2]) - 0.03); }
      for (let i = 0; i < N; i++) crepi.poly([P((s.l * i) / N, 0), P((s.l * (i + 1)) / N, 0), P((s.l * (i + 1)) / N, top[i + 1]), P((s.l * i) / N, top[i])], n);
      bas.boite(P(0, 0, 0), ax, Y, n, s.l, 0.35, 0.03);
      // ouvertures
      const fenetre = (u, y, w, h, avecVolets) => {
        blanc.boite(P(u - w / 2 - 0.07, y - 0.07, 0), ax, Y, n, w + 0.14, h + 0.14, 0.05);
        const v = (w - 0.06) / 2;
        for (const k of [0, 1]) vitre.boite(P(u - w / 2 + k * (v + 0.06), y, 0.02), ax, Y, n, v, h, 0.04);
        blanc.boite(P(u - w / 2 - 0.12, y - 0.13, 0), ax, Y, n, w + 0.24, 0.07, 0.12);
        if (avecVolets) for (const k of [-1, 1]) volet.boite(P(k < 0 ? u - w / 2 - 0.1 - w / 2 : u + w / 2 + 0.1, y - 0.03, 0), ax, Y, n, w / 2, h + 0.06, 0.05);
      };
      const etages = Math.min(3, Math.floor((mur - 0.1) / 2.55));
      for (let e = 0; e < etages; e++) {
        const y0 = e * 2.7, haut = Math.min(1.25, mur - y0 - 1.05 - 0.25);
        if (haut < 0.6) continue;
        const nb = Math.floor((s.l - 0.6) / 2.5);
        for (let i = 0; i < nb; i++) {
          const u = (s.l * (i + 0.5)) / nb;
          if (e === 0 && s === devant && !porteFaite && i === Math.floor(nb / 2)) {
            porteFaite = true;
            blanc.boite(P(u - 0.55, 0, 0), ax, Y, n, 1.1, 2.18, 0.05);
            porte.boite(P(u - 0.47, 0.05, 0.02), ax, Y, n, 0.94, 2.06, 0.05);
            bas.boite(P(u - 0.8, 0, 0), ax, Y, n, 1.6, 0.14, 0.6);
            continue;
          }
          fenetre(u, y0 + 0.95, 1.05, haut, s.l / nb > 2.4);
        }
      }
      // petite fenêtre dans le pignon
      const milieu = top[Math.round(N / 2)];
      if (milieu - mur > 2.1 && s.l > 3.5) fenetre(s.l / 2, mur + Math.min(0.7, (milieu - mur) * 0.22), 0.8, 0.95, false);
    }
    this.groupe.add(crepi.mesh(m.crepi), bas.mesh(m.soubassement), blanc.mesh(m.bois), vitre.mesh(m.vitre), volet.mesh(m.volet), porte.mesh(m.porte));
  }

  murLucarne(l, mur, m) {
    const { P, uc, w, s0, y0, ye, yh, fond, haut } = l.murs;
    const p = (u, y, s) => { const q = P(u, y, s); return [q[0], q[1] + mur, q[2]]; };
    const v = l.murs.versant, crepi = new Tas(), blanc = new Tas(), vitre = new Tas(), zinc = new Tas();
    const dehors = v.ez.map((x) => -x), ax = v.ex;
    // façade
    const f = [p(uc - w, y0 - 0.1, s0), p(uc + w, y0 - 0.1, s0), p(uc + w, ye, s0)];
    if (yh) f.push(p(uc, yh, s0));
    f.push(p(uc - w, ye, s0));
    crepi.poly(f, dehors);
    // joues
    for (const k of [-1, 1]) crepi.poly([p(uc + k * w, y0 - 0.1, s0), p(uc + k * w, haut(s0), s0), p(uc + k * w, haut(fond), fond)], ax.map((x) => x * k));
    // fenêtre
    const lf = Math.max(0.4, 2 * w - 0.5), hf = Math.max(0.3, ye - y0 - 0.32);
    blanc.boite(p(uc - lf / 2 - 0.06, y0 + 0.14, s0), ax, Y, dehors, lf + 0.12, hf + 0.12, 0.04);
    const vt = (lf - 0.05) / 2;
    for (const k of [0, 1]) vitre.boite(p(uc - lf / 2 + k * (vt + 0.05), y0 + 0.2, s0), ax, Y, dehors, vt, hf, 0.055);
    // bavette de zinc au pied de la façade
    const c = 1 / Math.hypot(1, v.tan), pente = [v.ez[0] * c, v.tan * c, v.ez[2] * c], nor = norme(cross(ax, pente)).map((x, _, t) => (t[1] < 0 ? -x : x));
    zinc.boite(add(p(uc - w - 0.08, y0, s0), pente, -0.22), ax, pente, nor, 2 * w + 0.16, 0.24, 0.055);
    for (const k of [-1, 1]) zinc.boite(p(uc + k * (w + 0.05) - 0.05, y0, s0), ax, pente, nor, 0.1, (fond - s0) / c, 0.055);
    this.groupe.add(crepi.mesh(m.crepi), blanc.mesh(m.bois), vitre.mesh(m.vitre), zinc.mesh(m.zinc));
  }

  accessoires(geo, mur, m) {
    const alu = new Tas(), verre = new Tas(), sol = new Tas(), brique = new Tas(), pierre = new Tas(), zinc = new Tas();
    const mitrons = [];
    for (const e of geo.elements) {
      const v = e.versant, c = 1 / Math.hypot(1, v.tan);
      const ey = [v.ez[0] * c, v.tan * c, v.ez[2] * c];
      let n = cross(v.ex, ey); if (n[1] < 0) n = n.map((x) => -x);
      const O = add(v.O, Y, mur);
      const P = (u, q, k) => add(add(add(O, v.ex, u), ey, q), n, k);
      if (e.genre === 'velux') {
        zinc.boite(P(e.u0 - 0.12, e.r0 - 0.18, 0), v.ex, ey, n, e.u1 - e.u0 + 0.24, e.r1 - e.r0 + 0.3, 0.055);
        alu.boite(P(e.u0, e.r0, 0.02), v.ex, ey, n, e.u1 - e.u0, e.r1 - e.r0, 0.09);
        verre.boite(P(e.u0 + 0.07, e.r0 + 0.07, 0.02), v.ex, ey, n, e.u1 - e.u0 - 0.14, e.r1 - e.r0 - 0.14, 0.1);
      } else if (e.genre === 'panneau') {
        sol.boite(P(e.u0, e.r0, 0.09), v.ex, ey, n, e.u1 - e.u0, e.r1 - e.r0, 0.04);
      } else if (e.genre === 'cheminee') {
        const lx = 0.95, lz = 0.55, base = e.s * v.tan - 0.5, sommet = v.run * v.tan + 0.75; // dépasse le faîtage
        const q = add(add(add(O, v.ex, e.u - lx / 2), v.ez, e.s - lz / 2), Y, base);
        const az = v.ez.map((x) => -x), h = sommet - base, o = add(q, v.ez, lz);
        // briques à l'échelle : 4 briques de 22 cm par motif
        const face = (a, b, larg, nn) => brique.poly([a, b, add(b, Y, h), add(a, Y, h)], nn, [[0, 0], [larg / 0.9, 0], [larg / 0.9, h / 0.6], [0, h / 0.6]]);
        const p00 = q, p10 = add(q, v.ex, lx), p01 = o, p11 = add(o, v.ex, lx);
        face(p00, p10, lx, az); face(p11, p01, lx, v.ez); face(p01, p00, lz, v.ex.map((x) => -x)); face(p10, p11, lz, v.ex);
        pierre.boite(add(add(add(q, v.ex, -0.07), az, 0.07), Y, h), v.ex, Y, v.ez, lx + 0.14, 0.09, lz + 0.14);
        for (const k of [0.28, 0.72]) mitrons.push(add(add(add(q, v.ex, lx * k), v.ez, lz / 2), Y, h + 0.09));
        // solin en zinc, qui suit la pente
        zinc.boite(P(e.u - lx / 2 - 0.13, (e.s - lz / 2) / c - 0.15, 0), v.ex, ey, n, lx + 0.26, lz / c + 0.3, 0.055);
      }
    }
    const matMitron = (this.mats.mitron ||= new T.MeshStandardMaterial({ color: 0xb8674a, roughness: 0.85, vertexColors: true, side: T.DoubleSide }));
    for (const p of mitrons) this.cylindre(p, add(p, Y, 0.32), 0.1, matMitron);
    for (const [t, mat] of [[alu, m.alu], [verre, m.vitre], [sol, m.solaire], [brique, m.brique], [pierre, m.soubassement], [zinc, m.zinc]]) if (t.pos.length) this.groupe.add(t.mesh(mat));
  }

  sol(geo) {
    const taille = Math.max(geo.L, geo.profondeur);
    this.scene.fog.near = taille * 3; this.scene.fog.far = taille * 11;
    this.ciel.scale.setScalar(taille * 14);
    this.matSol ||= new T.MeshStandardMaterial({
      roughness: 1,
      map: (() => {
        // herbe : petites touches de vert, répétées
        const t = dessin(256, 256, (x) => {
          x.fillStyle = '#a3b383'; x.fillRect(0, 0, 256, 256);
          let g = 7;
          const alea = () => (g = (g * 16807) % 2147483647) / 2147483647;
          for (let i = 0; i < 2600; i++) { x.fillStyle = ['#9bac7b', '#abba8b', '#96a776', '#b0be92'][i % 4]; x.fillRect(alea() * 256, alea() * 256, 1 + alea() * 3, 1 + alea() * 3); }
        });
        t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(90, 90); t.anisotropy = 8;
        return t;
      })(),
    });
    const s = new T.Mesh(new T.CircleGeometry(taille * 13, 64), this.matSol);
    s.rotation.x = -Math.PI / 2;
    s.position.set(geo.L / 2, 0, geo.profondeur / 2);
    s.receiveShadow = true;
    this.groupe.add(s);
  }
}

// Toit en 3D : type de toit déduit des faces saisies, pente, longueurs (faîtage, arêtiers, rives, égout)
// et vue 3D qu'on tourne au doigt (three.js, chargé seulement quand on ouvre la vue).

export const TYPES_TOIT = {
  '2pans': '2 pans (pignons)',
  '4pans': '4 pans (croupes)',
  appentis: '1 pan (appentis)',
};

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
const arr = (x) => Math.round(x * 100) / 100;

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

// Géométrie : hauteur, pente, longueurs et faces (coins en 3D, x le long de l'égout, y vers le haut, z en profondeur)
export function geometrieToit(t) {
  const L = Number(t.longueur), W = Number(t.largeur), r = Number(t.rampant);
  if (!(L > 0 && W > 0 && r > 0)) return { erreur: 'Saisissez la longueur, la largeur et le rampant.' };
  const run = t.type === 'appentis' ? W : W / 2; // projection horizontale du rampant
  if (r <= run) return { erreur: `Le rampant (${r} m) doit être plus long que ${t.type === 'appentis' ? 'la largeur' : 'la moitié de la largeur'} (${arr(run)} m).` };
  const h = Math.sqrt(r * r - run * run);
  const pente = deg(Math.atan2(h, run));
  const faces = [];
  const lin = { faitage: 0, aretiers: 0, rivesG: 0, rivesD: 0, egout: 0 };
  if (t.type === '2pans') {
    faces.push({ eave: [[0, 0, 0], [L, 0, 0]], pts: [[0, 0, 0], [L, 0, 0], [L, h, W / 2], [0, h, W / 2]] });
    faces.push({ eave: [[L, 0, W], [0, 0, W]], pts: [[L, 0, W], [0, 0, W], [0, h, W / 2], [L, h, W / 2]] });
    Object.assign(lin, { faitage: L, rivesG: 2 * r, rivesD: 2 * r, egout: 2 * L });
  } else if (t.type === '4pans') {
    const f = Math.max(0, L - W); // longueur du faîtage
    const a = Math.min(W, L) / 2; // retrait des croupes (même pente partout)
    const x0 = a, x1 = L - a;
    faces.push({ eave: [[0, 0, 0], [L, 0, 0]], pts: [[0, 0, 0], [L, 0, 0], [x1, h, W / 2], [x0, h, W / 2]] });
    faces.push({ eave: [[L, 0, W], [0, 0, W]], pts: [[L, 0, W], [0, 0, W], [x0, h, W / 2], [x1, h, W / 2]] });
    faces.push({ eave: [[0, 0, W], [0, 0, 0]], pts: [[0, 0, W], [0, 0, 0], [x0, h, W / 2]] });
    faces.push({ eave: [[L, 0, 0], [L, 0, W]], pts: [[L, 0, 0], [L, 0, W], [x1, h, W / 2]] });
    const aretier = Math.sqrt(a * a + (W / 2) * (W / 2) + h * h);
    Object.assign(lin, { faitage: f, aretiers: 4 * aretier, egout: 2 * L + 2 * W });
  } else {
    // appentis : égout devant (z = W), haut contre le mur (z = 0)
    faces.push({ eave: [[L, 0, W], [0, 0, W]], pts: [[L, 0, W], [0, 0, W], [0, h, 0], [L, h, 0]] });
    Object.assign(lin, { rivesG: r, rivesD: r, egout: L });
  }
  for (const k in lin) lin[k] = arr(lin[k]);
  const surfaceFaces = t.type === '4pans'
    ? arr((L + Math.max(0, L - W)) * r + W * r) // 2 trapèzes + 2 croupes
    : arr((t.type === '2pans' ? 2 : 1) * L * r);
  return { L, W, r, h: arr(h), pente: Math.round(pente), faces, lineaires: lin, surface: surfaceFaces };
}

// Pente mini de la fiche (« 31 ° ») en nombre
export const penteMini = (tuile) => {
  const m = String(tuile?.pente || '').match(/(\d+(?:[.,]\d+)?)/);
  return m ? Number(m[1].replace(',', '.')) : null;
};

// ---------- vue 3D ----------
let THREE = null;
export class Vue3D {
  constructor(conteneur) {
    this.el = conteneur;
    this.pret = this.init();
  }

  async init() {
    THREE ||= await import('../vendor/three/three.min.js');
    const T = THREE;
    this.renderer = new T.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.el.appendChild(this.renderer.domElement);
    this.scene = new T.Scene();
    this.scene.background = new T.Color(0xdfe9f2);
    this.camera = new T.PerspectiveCamera(40, 1, 0.1, 500);
    this.scene.add(new T.HemisphereLight(0xffffff, 0x8a8f7a, 1.6));
    const soleil = new T.DirectionalLight(0xffffff, 2.2);
    soleil.position.set(-30, 40, 25);
    this.scene.add(soleil);
    this.controls = new T.OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.addEventListener('change', () => this.dessiner());
    this.groupe = new T.Group();
    this.scene.add(this.groupe);
    const sol = new T.Mesh(new T.PlaneGeometry(400, 400), new T.MeshLambertMaterial({ color: 0xb9c3a5 }));
    sol.rotation.x = -Math.PI / 2;
    this.scene.add(sol);
    new ResizeObserver(() => this.taille()).observe(this.el);
    this.taille();
    const boucle = () => { if (this.controls.update()) this.dessiner(); requestAnimationFrame(boucle); };
    requestAnimationFrame(boucle);
  }

  taille() {
    if (!this.renderer) return;
    const w = this.el.clientWidth || 300, h = this.el.clientHeight || 260;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dessiner();
  }

  dessiner() { if (this.renderer) this.renderer.render(this.scene, this.camera); }

  // tex : { url, largeurM, hauteurM } ou null (teinte unie)
  async afficher(geo, tex) {
    await this.pret;
    const T = THREE;
    for (const o of [...this.groupe.children]) { this.groupe.remove(o); o.geometry?.dispose(); }
    if (!geo || geo.erreur) { this.dessiner(); return; }
    const mur = 2.7; // hauteur des murs
    const { L, W } = geo;
    let matToit;
    if (tex) {
      const t = await new T.TextureLoader().loadAsync(tex.url);
      t.wrapS = t.wrapT = T.RepeatWrapping;
      t.colorSpace = T.SRGBColorSpace;
      t.repeat.set(1 / tex.largeurM, 1 / tex.hauteurM);
      t.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      matToit = new T.MeshLambertMaterial({ map: t, side: T.DoubleSide });
    } else {
      matToit = new T.MeshLambertMaterial({ color: 0xb4553a, side: T.DoubleSide });
    }
    const matMur = new T.MeshLambertMaterial({ color: 0xeadfc8, side: T.DoubleSide });
    const ajouter = (pts, mat, uv) => {
      const pos = [], uvs = [];
      for (let i = 1; i + 1 < pts.length; i++) {
        for (const k of [0, i, i + 1]) { pos.push(pts[k][0], pts[k][1], pts[k][2]); if (uv) uvs.push(...uv[k]); }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      if (uv) g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
      g.computeVertexNormals();
      const m = new T.Mesh(g, mat);
      this.groupe.add(m);
      return g;
    };
    const lignes = new T.LineBasicMaterial({ color: 0x3a2a22 });
    // toit, posé sur les murs
    for (const f of geo.faces) {
      const pts = f.pts.map(([x, y, z]) => [x, y + mur, z]);
      const [A, B] = f.eave.map(([x, y, z]) => [x, y + mur, z]);
      const ex = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
      const n = Math.hypot(...ex); ex.forEach((v, i) => (ex[i] = v / n));
      const uv = pts.map((P) => {
        const d = [P[0] - A[0], P[1] - A[1], P[2] - A[2]];
        const u = d[0] * ex[0] + d[1] * ex[1] + d[2] * ex[2];
        const v = Math.hypot(d[0] - u * ex[0], d[1] - u * ex[1], d[2] - u * ex[2]);
        return [u, v];
      });
      const g = ajouter(pts, matToit, uv);
      this.groupe.add(new T.LineSegments(new T.EdgesGeometry(g), lignes));
    }
    // murs
    const boite = new T.Mesh(new T.BoxGeometry(L, mur, W), matMur);
    boite.position.set(L / 2, mur / 2, W / 2);
    this.groupe.add(boite);
    const h = geo.h;
    if (geo.faces.length === 2) { // pignons
      ajouter([[0, mur, 0], [0, mur, W], [0, mur + h, W / 2]], matMur);
      ajouter([[L, mur, 0], [L, mur, W], [L, mur + h, W / 2]], matMur);
    } else if (geo.faces.length === 1) { // appentis : murs de côté
      ajouter([[0, mur, 0], [0, mur, W], [0, mur + h, 0]], matMur);
      ajouter([[L, mur, 0], [L, mur, W], [L, mur + h, 0]], matMur);
      ajouter([[0, mur, 0], [L, mur, 0], [L, mur + h, 0], [0, mur + h, 0]], matMur);
    }
    // caméra : vue de trois quarts
    const taille = Math.max(L, W, mur + h);
    this.controls.target.set(L / 2, (mur + h) / 2, W / 2);
    this.camera.position.set(L / 2 - taille * 0.9, mur + h + taille * 0.45, W / 2 + taille * 1.3);
    this.controls.update();
    this.dessiner();
  }
}

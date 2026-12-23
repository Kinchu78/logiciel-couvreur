// Retouche au doigt : recouvrir un bout de toit oublié, ou enlever un endroit recouvert en trop.
// Un simple toucher suffit pour une lucarne, une cheminée ou un Velux : objet() en trouve le contour. En glissant, le doigt
// peint directement dans le contour (masque) des faces ; la pose des tuiles de la face ne change pas.
const TOUCHER = 0.006; // au-delà (en part de la photo), le doigt a glissé : il peint
const toile = (W, H) => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };

// objet(couvert, x, y, mode) : contour touché, { deja: true } ou null ; dire(etat) : 'cherche' | 'trouve' | 'deja' | 'rien'
export function creerPinceau({ photo, pans, choisir, redessiner, enregistrer, couleur, objet, dire }) {
  let actif = false, mode = 'enlever', taille = 0.03, trait = null, occupe = false;
  const calques = new Map(); // pan.id → { masque, teinte }
  const historique = [];

  async function charger(p) {
    const { width: W, height: H } = photo(), m = toile(W, H), cx = m.getContext('2d', { willReadFrequently: true });
    if (p.masque) {
      const im = new Image(); im.src = p.masque; await im.decode(); cx.drawImage(im, 0, 0, W, H);
    } else if (p.coins) {
      const poly = (pts) => { cx.beginPath(); pts.forEach(([x, y], i) => (i ? cx.lineTo(x, y) : cx.moveTo(x, y))); cx.closePath(); cx.fill(); };
      cx.fillStyle = '#fff'; poly(p.coins);
      cx.globalCompositeOperation = 'destination-out'; for (const ex of p.exclusions || []) poly(ex);
      cx.globalCompositeOperation = 'source-over';
    }
    const t = toile(W, H); calques.set(p.id, { masque: m, teinte: t }); teinter(p.id);
  }
  function teinter(id) {
    const { masque, teinte } = calques.get(id), cx = teinte.getContext('2d');
    cx.globalCompositeOperation = 'copy'; cx.drawImage(masque, 0, 0);
    cx.globalCompositeOperation = 'source-in'; cx.fillStyle = couleur(pans().findIndex((p) => p.id === id)); cx.fillRect(0, 0, teinte.width, teinte.height);
    cx.globalCompositeOperation = 'source-over';
  }
  const toutCharger = async () => { calques.clear(); await Promise.all(pans().filter((p) => p.coins).map(charger)); redessiner(); };

  // Face à agrandir : celle sous le doigt, sinon la plus proche
  function faceProche(x, y) {
    const G = Math.max(photo().width, photo().height);
    for (let r = 0; r < G * 0.4; r += G * 0.008) for (let a = 0; a < (r ? 24 : 1); a++) {
      const X = Math.round(x + r * Math.cos(a * Math.PI / 12)), Y = Math.round(y + r * Math.sin(a * Math.PI / 12));
      if (X < 0 || Y < 0 || X >= photo().width || Y >= photo().height) continue;
      for (const [id, c] of calques) if (c.masque.getContext('2d').getImageData(X, Y, 1, 1).data[3] > 127) return id;
    }
    return null;
  }

  function ligne(cx, a, b, coul) {
    cx.lineCap = cx.lineJoin = 'round'; cx.lineWidth = rayon() * 2; cx.strokeStyle = coul;
    cx.beginPath(); cx.moveTo(...a); cx.lineTo(b[0] + 0.01, b[1]); cx.stroke();
  }
  const rayon = () => taille * Math.max(photo().width, photo().height) / 2;

  function tracer(a, b) {
    if (trait.mode === 'enlever') {
      for (const { masque, teinte } of calques.values()) for (const c of [masque, teinte]) { const cx = c.getContext('2d'); cx.globalCompositeOperation = 'destination-out'; ligne(cx, a, b, '#000'); cx.globalCompositeOperation = 'source-over'; }
    } else {
      ligne(trait.toile.getContext('2d'), a, b, '#fff');
      ligne(calques.get(trait.id).teinte.getContext('2d'), a, b, couleur(pans().findIndex((p) => p.id === trait.id)));
    }
  }

  // Un toucher sans glisser : le contour de l'objet remplace le point du doigt ; rien trouvé, le point reste
  async function unToucher(t) {
    const { width: W, height: H } = photo(), couvert = new Uint8Array(W * H);
    occupe = true; dire('cherche');
    try {
      for (const p of pans()) if (p.coins) await charger(p); // sans le point du doigt
      for (const { masque } of calques.values()) { const d = masque.getContext('2d').getImageData(0, 0, W, H).data; for (let i = 0; i < W * H; i++) if (d[i * 4 + 3] > 127) couvert[i] = 1; }
      const o = await objet(couvert, ...t.depart, t.mode);
      if (!actif) return;
      if (o?.deja) { t.annule = true; redessiner(); dire('deja'); return; }
      if (o) {
        const forme = toile(W, H), cx = forme.getContext('2d'), im = cx.createImageData(W, H);
        for (let i = 0; i < W * H; i++) if (o.masque[i]) im.data[i * 4 + 3] = 255;
        cx.putImageData(im, 0, 0);
        if (t.mode === 'ajouter') t.toile = forme;
        else for (const { masque, teinte } of calques.values()) for (const c of [masque, teinte]) { const k = c.getContext('2d'); k.globalCompositeOperation = 'destination-out'; k.drawImage(forme, 0, 0); k.globalCompositeOperation = 'source-over'; }
        dire('trouve'); return;
      }
    } catch (e) { console.error(e); } finally { occupe = false; }
    if (!actif) return;
    trait = t; tracer(t.depart, t.depart); trait = null; dire('rien');
  }

  return {
    get actif() { return actif; }, get mode() { return mode; }, get rayon() { return rayon(); }, get annulable() { return historique.length > 0; },
    teinte: (p) => (actif && calques.has(p.id) ? calques.get(p.id).teinte : null),
    async ouvrir(m) { actif = true; if (m) mode = m; historique.length = 0; trait = null; await toutCharger(); },
    fermer() { actif = false; trait = null; calques.clear(); },
    regler(r) { if (r.mode) mode = r.mode; if (r.taille) taille = r.taille; },
    commencer(x, y) {
      if (occupe) return false;
      const id = mode === 'ajouter' ? faceProche(x, y) : null;
      if (!calques.size || (mode === 'ajouter' && !id)) return false;
      if (id) choisir(pans().findIndex((p) => p.id === id));
      trait = { mode, id, dernier: [x, y], depart: [x, y], loin: 0, toile: mode === 'ajouter' ? toile(photo().width, photo().height) : null };
      tracer([x, y], [x, y]); return true;
    },
    continuer(x, y) { if (!trait) return; tracer(trait.dernier, [x, y]); trait.dernier = [x, y]; trait.loin = Math.max(trait.loin, Math.hypot(x - trait.depart[0], y - trait.depart[1])); },
    async terminer() {
      if (!trait) return;
      const t = trait; trait = null;
      if (objet && t.loin < TOUCHER * Math.max(photo().width, photo().height)) await unToucher(t);
      if (!actif || t.annule) return;
      historique.push(new Map(pans().map((p) => [p.id, p.masque]))); if (historique.length > 30) historique.shift();
      if (t.id) {
        // le trait ne déborde pas sur les autres faces, qui ont déjà leurs tuiles
        const cx = t.toile.getContext('2d'); cx.globalCompositeOperation = 'destination-out';
        for (const [id, c] of calques) if (id !== t.id) cx.drawImage(c.masque, 0, 0);
        calques.get(t.id).masque.getContext('2d').drawImage(t.toile, 0, 0); teinter(t.id);
      }
      for (const p of pans()) if (calques.has(p.id) && (!t.id || t.id === p.id)) p.masque = calques.get(p.id).masque.toDataURL('image/png');
      enregistrer(); redessiner();
    },
    async annuler() {
      if (occupe) return;
      const avant = historique.pop(); if (!avant) return;
      for (const p of pans()) if (avant.has(p.id)) p.masque = avant.get(p.id);
      await toutCharger(); enregistrer();
    },
  };
}

// Retouche au doigt : recouvrir un bout de toit oublié, ou enlever un endroit recouvert en trop.
// Le doigt peint directement dans le contour (masque) des faces ; la pose des tuiles de la face ne change pas.
const toile = (W, H) => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };

export function creerPinceau({ photo, pans, choisir, redessiner, enregistrer, couleur }) {
  let actif = false, mode = 'ajouter', taille = 0.03, trait = null;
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

  return {
    get actif() { return actif; }, get mode() { return mode; }, get rayon() { return rayon(); }, get annulable() { return historique.length > 0; },
    teinte: (p) => (actif && calques.has(p.id) ? calques.get(p.id).teinte : null),
    async ouvrir() { actif = true; historique.length = 0; trait = null; await toutCharger(); },
    fermer() { actif = false; trait = null; calques.clear(); },
    regler(r) { if (r.mode) mode = r.mode; if (r.taille) taille = r.taille; },
    commencer(x, y) {
      const id = mode === 'ajouter' ? faceProche(x, y) : null;
      if (!calques.size || (mode === 'ajouter' && !id)) return false;
      if (id) choisir(pans().findIndex((p) => p.id === id));
      trait = { mode, id, dernier: [x, y], toile: mode === 'ajouter' ? toile(photo().width, photo().height) : null };
      tracer([x, y], [x, y]); return true;
    },
    continuer(x, y) { if (!trait) return; tracer(trait.dernier, [x, y]); trait.dernier = [x, y]; },
    terminer() {
      if (!trait) return;
      const t = trait; trait = null;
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
      const avant = historique.pop(); if (!avant) return;
      for (const p of pans()) if (avant.has(p.id)) p.masque = avant.get(p.id);
      await toutCharger(); enregistrer();
    },
  };
}

// Des faces trouvées sur la photo aux pans du chantier : contour, coins, taille estimée d'après les tuiles en place, et
// géométrie commune aux morceaux d'un même versant. La taille ne sert qu'à l'image : le métré demande de vraies mesures.
import * as detection from './detection.js';
import { estimerDimensions, echelleVersants } from './echelle.js';

const dixieme = (x) => Math.round(x * 10) / 10;

// Toit en chantier : les morceaux d'un même versant (coupé par une lucarne, une échelle) partagent un seul repère, pour
// que les rangs de la nouvelle tuile se suivent
function plansChantier(photo, fs) {
  const W = photo.width, H = photo.height, plans = new Map();
  for (const [g, pl] of (fs.plans || []).entries()) {
    if (pl.membres.length < 2 && !(pl.lucarnes && pl.lucarnes.length)) continue;
    const geo = pl.coins ? { forme: 'rectangle', coins: pl.coins } : detection.coinsDepuisMasque(pl.masque, W, H);
    if (!geo) continue;
    const plan = { id: `v${g}`, forme: geo.forme, coins: geo.coins, lucarnes: pl.lucarnes || [] };
    let e = null;
    try { e = estimerDimensions(photo, plan, pl.masque); } catch (err) { console.error(err); }
    if (!e) continue;
    plans.set(g, Object.assign(plan, { largeurBas: e.largeurBas, largeurHaut: e.largeurHaut || '', rampant: e.rampant }));
  }
  return plans;
}

// Taille d'une face estimée en comptant les rangs et les colonnes de tuiles en place
export function tailleEstimee(photo, pan, masque) {
  try {
    const e = pan.coins ? estimerDimensions(photo, pan, masque) : null;
    return e ? { largeurBas: e.largeurBas, largeurHaut: e.largeurHaut, rampant: e.rampant, ancienne: e.ancienne } : null;
  } catch (err) { console.error(err); return null; }
}

// fs : résultat de chercherToutesFaces → [{ forme, coins, masque (image), chantier, plan, estime }], les plus grandes d'abord
export function pansDepuisFaces(photo, fs) {
  const W = photo.width, H = photo.height, retenues = fs.filter((f) => f.proba >= 0.5).sort((a, b) => b.aire - a.aire);
  const chantier = plansChantier(photo, fs), vs = retenues.filter((f) => f.versant), pans = [];
  const ech = vs.length ? echelleVersants(photo, vs.map((f) => ({ ...f.versant, masque: f.masque, aire: f.aire }))) : null;
  for (const [k, f] of retenues.entries()) {
    const e = f.versant ? ech.echelles[vs.indexOf(f)] : 0;
    const geo = detection.coinsDepuisMasque(f.masque, W, H);
    if (!geo) continue;
    const pan = { forme: geo.forme, coins: geo.coins, masque: detection.masqueVersDataURL(f.masque, W, H), chantier: !!f.chantier, plan: chantier.get(f.plan) || null };
    if (e) {
      const v = f.versant, L = v.L * e, R = v.R * e;
      pan.plan = { id: `f${k}`, forme: 'rectangle', ...v, echelle: e };
      pan.estime = { largeurBas: dixieme(L), largeurHaut: geo.forme === 'trapeze' ? dixieme(L * partHaut(geo.coins)) : null, rampant: dixieme(R), ancienne: ech.ancienne };
    } else pan.estime = tailleEstimee(photo, pan, f.masque);
    pans.push(pan);
  }
  return pans;
}
const partHaut = (c) => Math.min(0.95, Math.max(0.1, Math.hypot(c[0][0] - c[1][0], c[0][1] - c[1][1]) / Math.hypot(c[2][0] - c[3][0], c[2][1] - c[3][1])));

// Géométrie de pose de chaque pan, en mètres. Une face mesurée par le couvreur met tout le toit à l'échelle.
export function geometriePose(pans) {
  const l = [];
  for (const p of pans) if (p.plan && p.plan.echelle && p.mesure) { if (p.rampant > 0) l.push(Math.log(p.rampant / p.plan.R / p.plan.echelle)); if (p.largeurBas > 0 && p.forme !== 'triangle') l.push(Math.log(p.largeurBas / p.plan.L / p.plan.echelle)); }
  const mesuree = l.length ? Math.exp(l.reduce((s, x) => s + x, 0) / l.length) : 1;
  return pans.map((p) => {
    if (!p.plan || !p.plan.echelle) return p.plan && p.plan.coins && p.plan.largeurBas > 0 && p.plan.rampant > 0 ? p.plan : p;
    const e = mesuree * p.plan.echelle;
    return { ...p.plan, largeurBas: p.plan.L * e, rampant: p.plan.R * e, aretes: p.plan.aretes.map((a) => ({ ...a, dp: a.dp / e, dq: a.dq / e, long: a.long * e })),
      petitsToits: (p.plan.lucarnes || []).map((l) => ({ faces: l.faces.map((f) => ({ ...f, L: f.L * e, R: f.R * e })), aretes: l.aretes.map((a) => ({ ...a, dp: a.dp / e, dq: a.dq / e, long: a.long * e })) })), lucarnes: null };
  });
}

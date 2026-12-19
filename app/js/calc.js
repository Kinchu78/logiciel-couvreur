// Calcul des quantités : code classique, sans IA.
// Les pans sont décrits en vraie grandeur (mètres) :
//   rectangle : largeurBas × rampant
//   trapeze   : largeurBas à l'égout, largeurHaut au faîtage
//   triangle  : croupe, largeurBas à l'égout, pointe au faîtage

const arrondiSup = (x) => Math.ceil(x - 1e-9);
const r2 = (x) => Math.round(x * 100) / 100;
const fr = (x) => String(r2(x)).replace('.', ',');

export function largeurHautPan(pan) {
  if (pan.forme === 'triangle') return 0;
  if (pan.forme === 'trapeze') return Math.max(0, Number(pan.largeurHaut) || 0);
  return Number(pan.largeurBas) || 0;
}

// largeur du pan à la hauteur y (m, mesurée le long du rampant depuis l'égout)
export function largeurA(pan, y) {
  const B = Number(pan.largeurBas) || 0;
  const T = largeurHautPan(pan);
  const R = Number(pan.rampant) || 0;
  if (R <= 0) return 0;
  const t = Math.min(Math.max(y / R, 0), 1);
  return B + (T - B) * t;
}

export function surfacePan(pan) {
  const B = Number(pan.largeurBas) || 0;
  const R = Number(pan.rampant) || 0;
  return ((B + largeurHautPan(pan)) / 2) * R;
}

export function panValide(pan) {
  return (Number(pan.largeurBas) || 0) > 0 && (Number(pan.rampant) || 0) > 0;
}

// Calcul d'un pan : rangées, tuiles, liteaux, contre-liteaux, chevrons
export function calculPan(pan, tuile, reglages) {
  const p = tuile.pureau / 100; // m
  const lu = tuile.largeurUtile / 100; // m
  const R = Number(pan.rampant) || 0;
  const surface = surfacePan(pan);
  const deduction = Math.min(Math.max(Number(pan.deduction) || 0, 0), surface);
  const surfaceNette = surface - deduction;

  const rangs = arrondiSup(R / p);
  let tuilesBrut = 0;
  const parRang = [];
  for (let i = 0; i < rangs; i++) {
    const y = Math.min((i + 0.5) * p, R);
    const n = arrondiSup(largeurA(pan, y) / lu);
    parRang.push(n);
    tuilesBrut += n;
  }
  // surfaces déduites (lucarnes, fenêtres de toit, cheminées)
  const densite = 1 / (p * lu);
  tuilesBrut = Math.max(0, tuilesBrut - Math.floor(deduction * densite));

  // une longueur de liteau par rang (30 rangs = 30 longueurs de liteau)
  let liteauxMl = 0;
  for (let j = 0; j < rangs; j++) liteauxMl += largeurA(pan, Math.min(j * p, R));
  liteauxMl = Math.max(0, liteauxMl - deduction / p);

  // contre-liteaux et chevrons : une ligne tous les "entraxe" mètres
  const e = Number(reglages.entraxeChevrons) || 0.6;
  const largeurMax = Math.max(Number(pan.largeurBas) || 0, largeurHautPan(pan));
  const nbChevrons = arrondiSup(largeurMax / e) + 1;
  const contreLiteauxMl = surface / e + R;

  return {
    nom: pan.nom,
    surface: r2(surface),
    surfaceNette: r2(surfaceNette),
    rangs,
    parRang,
    tuilesBrut,
    liteauxMl: r2(liteauxMl),
    contreLiteauxMl: r2(contreLiteauxMl),
    nbChevrons,
    longueurChevron: r2(R + (Number(reglages.debord) || 0)),
  };
}

const ACCESSOIRES = [
  { cle: 'faitage', acc: 'faitiere', nom: 'Faîtières' },
  { cle: 'aretiers', acc: 'aretier', nom: 'Arêtiers' },
  { cle: 'egout', acc: 'egout', nom: "Tuiles courtes d'égout (doublis)" },
  { cle: 'noues', acc: 'noue', nom: 'Tuiles de noue' },
];

// Calcul complet du chantier
// tuile : { nom, coloris, famille, pureau (cm), largeurUtile (cm), accessoires }
// lineaires : { faitage, aretiers, noues, rivesG, rivesD, egout } en mètres
// options : { typeRive, cheminees, velux }
export const TYPES_RIVE = {
  rabat: { nom: 'Rive à rabat', parMlTuile: true, cotes: true },
  universelle: { nom: 'Rive universelle', parMlTuile: true },
  normande: { nom: 'Rive normande', parMlTuile: false },
  astragale: { nom: 'Rive astragale', parMlTuile: false },
};

export function calculChantier(pans, tuile, lineaires, reglages, options = {}) {
  const valides = pans.filter(panValide);
  const detailPans = valides.map((pan) => calculPan(pan, tuile, reglages));
  const lin = {};
  for (const k of ['faitage', 'aretiers', 'noues', 'rivesG', 'rivesD', 'egout']) lin[k] = Math.max(0, Number(lineaires?.[k]) || 0);
  // anciens chantiers : une seule longueur de rives, partagée moitié gauche / moitié droite
  const ancien = Math.max(0, Number(lineaires?.rives) || 0);
  if (ancien && !lin.rivesG && !lin.rivesD) { lin.rivesG = ancien / 2; lin.rivesD = ancien / 2; }

  const complexe = lin.aretiers > 0 || lin.noues > 0;
  const pertes = Number(complexe ? reglages.pertesTuilesComplexe : reglages.pertesTuiles) || 0;
  const pertesLit = Number(reglages.pertesLiteaux) || 0;

  const somme = (k) => detailPans.reduce((s, d) => s + d[k], 0);
  const surface = somme('surface');
  const surfaceNette = somme('surfaceNette');
  const tuilesBrut = somme('tuilesBrut');
  const rangs = somme('rangs');
  const tuiles = arrondiSup(tuilesBrut * (1 + pertes / 100));

  const nomTuile = `Tuile ${tuile.marque ? tuile.marque + ' ' : ''}${tuile.nom}${tuile.coloris ? ' ' + tuile.coloris : ''}`;
  const lignes = [];
  const add = (categorie, designation, quantite, unite, detail = '') => {
    if (quantite > 0) lignes.push({ categorie, designation, quantite, unite, detail });
  };

  add('Couverture', nomTuile, tuiles, 'u',
    `${tuilesBrut} tuiles sur ${rangs} rangées, pureau ${fr(tuile.pureau)} cm, + ${fr(pertes)} % de pertes`);

  for (const a of ACCESSOIRES) {
    const parMl = Number(tuile.accessoires?.[a.acc]) || 0;
    const ml = lin[a.cle];
    if (ml <= 0) continue;
    if (parMl > 0) {
      add('Accessoires', `${a.nom} ${tuile.nom}`, arrondiSup(ml * parMl), 'u', `${fr(ml)} ml × ${fr(parMl)} au ml`);
    } else if (a.cle === 'noues') {
      add('Accessoires', 'Noue (zinc ou alu)', r2(ml), 'ml', '');
    } else if (a.cle === 'egout') {
      add('Accessoires', "Closoir / grille d'égout", r2(ml), 'ml', '');
    }
  }
  // rives
  const type = TYPES_RIVE[options.typeRive] || TYPES_RIVE.rabat;
  const parMlRive = Number(tuile.accessoires?.rive) || 0;
  const mlRives = lin.rivesG + lin.rivesD;
  if (mlRives > 0) {
    if (type.parMlTuile && parMlRive > 0) {
      if (type.cotes) {
        add('Accessoires', `${type.nom} gauche ${tuile.nom}`, arrondiSup(lin.rivesG * parMlRive), 'u', `${fr(lin.rivesG)} ml × ${fr(parMlRive)} au ml`);
        add('Accessoires', `${type.nom} droite ${tuile.nom}`, arrondiSup(lin.rivesD * parMlRive), 'u', `${fr(lin.rivesD)} ml × ${fr(parMlRive)} au ml`);
      } else {
        add('Accessoires', `${type.nom} ${tuile.nom}`, arrondiSup(mlRives * parMlRive), 'u', `${fr(mlRives)} ml × ${fr(parMlRive)} au ml`);
      }
    } else {
      add('Accessoires', type.nom, r2(mlRives), 'ml', `gauche ${fr(lin.rivesG)} ml + droite ${fr(lin.rivesD)} ml`);
    }
  }
  if (lin.faitage + lin.aretiers > 0) {
    add('Accessoires', 'Closoir ventilé de faîtage', r2(lin.faitage + lin.aretiers), 'ml', 'faîtage + arêtiers');
  }

  const liteauxMl = somme('liteauxMl') * (1 + pertesLit / 100);
  const Lp = Number(reglages.liteauLongueur) || 4;
  const section = tuile.liteauSection || reglages.liteauSection || '27 × 40';
  add('Bois', `Liteaux ${section} mm, longueur ${fr(Lp)} m`, arrondiSup(liteauxMl / Lp), 'u',
    `${rangs} rangs = ${rangs} lignes de liteau, ${fr(liteauxMl)} ml, + ${fr(pertesLit)} % de chutes`);

  if (reglages.contreLiteaux) {
    const cl = somme('contreLiteauxMl') * (1 + pertesLit / 100);
    add('Bois', `Contre-liteaux ${reglages.contreLiteauSection} mm, longueur ${fr(Lp)} m`, arrondiSup(cl / Lp), 'u',
      `${fr(cl)} ml, un tous les ${fr(reglages.entraxeChevrons)} m`);
  }
  if (reglages.chevrons) {
    for (const d of detailPans) {
      add('Bois', `Chevrons ${reglages.chevronSection} mm, ${fr(d.longueurChevron)} m (${d.nom})`, d.nbChevrons, 'u',
        `entraxe ${fr(reglages.entraxeChevrons)} m`);
    }
  }
  if (reglages.ecran) {
    const s = surfaceNette * (1 + (Number(reglages.ecranRecouvrement) || 0) / 100);
    const rouleau = Number(reglages.ecranRouleau) || 75;
    add('Écran', 'Écran de sous-toiture', arrondiSup(s / rouleau), arrondiSup(s / rouleau) > 1 ? 'rouleaux' : 'rouleau',
      `${fr(s)} m² avec ${fr(reglages.ecranRecouvrement)} % de recouvrement, rouleaux de ${fr(rouleau)} m²`);
  }

  // ouvrages
  const nbCheminees = Math.max(0, Math.round(Number(options.cheminees) || 0));
  const nbVelux = Math.max(0, Math.round(Number(options.velux) || 0));
  add('Ouvrages', 'Abergement de cheminée', nbCheminees, 'u', 'surface à déduire dans le pan');
  add('Ouvrages', 'Fenêtre de toit (Velux) avec raccord', nbVelux, 'u', 'surface à déduire dans le pan');

  return {
    pans: detailPans,
    surface: r2(surface),
    surfaceNette: r2(surfaceNette),
    rangs,
    tuilesBrut,
    tuiles,
    pertes,
    lignes,
  };
}

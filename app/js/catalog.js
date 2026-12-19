// Catalogue des tuiles : valeurs reprises des fiches fabricant (Terreal, Koramic).
// Toutes les valeurs de calcul restent modifiables dans l'appli.
// pureau : pureau longitudinal en cm (options = valeurs de la fiche, ou [min, max] si variable)
// largeurUtile : pureau latéral en cm
// accessoires : nombre de pièces au mètre linéaire (fiche produit)

import { MODELES_WB } from './catalogue-wb.js';

// Section des liteaux selon le type de tuile (règle du couvreur)
export const SECTION_LITEAU = { plate: '20 × 40', emboitement: '27 × 40', beton: '40 × 40' };

export const MODELES = [
  {
    id: '1PO', nom: 'Pommard', marque: 'Terreal', famille: 'plate',
    description: 'Tuile plate 17 × 26, pureau brouillé',
    pureauOptions: [9.5, 9, 8.5], pureau: 9, pureauMin: 8.5, pureauMax: 9.5,
    largeurUtile: 17, parM2: { 9.5: 62, 9: 65, 8.5: 68 }, masse: 1.3,
    accessoires: { faitiere: 3, aretier: 3, rive: 6, egout: 6, noue: 11 },
    source: 'Fiche technique 1PO et fiche produit Pommard (Terreal)',
    coloris: [
      { id: '1PO_Pommard_Aurore', nom: 'Aurore' },
      { id: '1PO_Pommard_Dune', nom: 'Dune' },
      { id: '1PO_Pommard_Panache_Automne', nom: 'Panaché Automne' },
      { id: '1PO_Pommard_Sable_Bourgogne', nom: 'Sablé Bourgogne' },
      { id: '1PO_Pommard_Sable_Lauze', nom: 'Sablé Lauze' },
      { id: '1PO_Pommard_Sable_Normand', nom: 'Sablé Normand' },
    ],
  },
  {
    id: '1EM', nom: 'Eminence', marque: 'Terreal', famille: 'plate',
    description: 'Tuile plate 17 × 27',
    pureauOptions: [10, 9.5, 9], pureau: 9.5, pureauMin: 9, pureauMax: 10,
    largeurUtile: 17, parM2: { 10: 59, 9.5: 62, 9: 65 }, masse: 1.2,
    accessoires: { faitiere: 3, aretier: 3, rive: 6, egout: 6, noue: 11 },
    source: 'Fiche technique 1EM et fiche produit Eminence (Terreal)',
    coloris: [
      { id: '1EM_Eminence_Ardoise_Irise', nom: 'Ardoise Irisé' },
      { id: '1EM_Eminence_Brun', nom: 'Brun' },
      { id: '1EM_Eminence_Longchamp', nom: 'Longchamp' },
      { id: '1EM_Eminence_Rouge_Flamme', nom: 'Rouge Flammé' },
      { id: '1EM_Eminence_Sable_Bourgogne', nom: 'Sablé Bourgogne' },
    ],
  },
  {
    id: '1CN', nom: 'Côte de Nuits PV', marque: 'Terreal', famille: 'emboitement',
    description: 'Petit moule à pureau variable, 14 au m²',
    pureauOptions: [], pureau: 36, pureauMin: 31, pureauMax: 36.3,
    largeurUtile: 19.6, parM2: null, masse: 3,
    accessoires: { faitiere: 2.5, aretier: 2.6, rive: 3, egout: 0, noue: 0 },
    source: 'Fiche technique 1CN et fiche produit Côte de Nuits PV (Terreal)',
    coloris: [],
  },
  {
    id: '1TCU', nom: 'Tuile à Côte Universelle', marque: 'Terreal', famille: 'emboitement',
    description: 'Grand moule traditionnel, 12 au m²',
    pureauOptions: [], pureau: 37, pureauMin: 32, pureauMax: 37,
    largeurUtile: 22.2, parM2: null, masse: 3.6,
    accessoires: { faitiere: 2.5, aretier: 3, rive: 3, egout: 0, noue: 0 },
    source: 'Fiche technique 1TCU et fiche produit (Terreal)',
    coloris: [],
  },
  {
    id: '1VPV', nom: 'Volnay PV', marque: 'Terreal', famille: 'emboitement',
    description: 'Grand moule à pureau variable, 10 au m²',
    pureauOptions: [], pureau: 40.8, pureauMin: 34, pureauMax: 40.8,
    largeurUtile: 24.8, parM2: null, masse: 4.5,
    accessoires: { faitiere: 2.5, aretier: 2.5, rive: 2.5, egout: 0, noue: 0 },
    aVerifier: 'Accessoires : valeurs courantes, à vérifier sur la fiche produit',
    source: 'Fiche technique 1VPV (Terreal)',
    coloris: [],
  },
  {
    id: 'ALEGRA', nom: 'Alegra 10', marque: 'Koramic', famille: 'emboitement',
    description: 'Grand moule à onde douce, 10,5 au m²',
    pureauOptions: [37.5, 36.5, 35.5, 34.5], pureau: 37.5, pureauMin: 34.5, pureauMax: 37.5,
    largeurUtile: 25.1, parM2: { 37.5: 10.5, 36.5: 11, 35.5: 11.5, 34.5: 11.5 }, masse: 4.2,
    accessoires: { faitiere: 2.5, aretier: 2.5, rive: 2.8, egout: 0, noue: 0 },
    source: 'Fiche produit Alegra (Koramic)',
    coloris: [],
  },
];

// Grand catalogue (fiches wienerberger.fr) : complète les modèles écrits à la main
// (Pommard, Eminence, Alegra gardent leurs valeurs de pureau détaillées, avec les coloris en plus)
for (const w of MODELES_WB) {
  const m = MODELES.find((x) => x.id === w.id);
  if (!m) { MODELES.push(w); continue; }
  for (const c of w.coloris) if (!m.coloris.some((x) => x.id === c.id)) m.coloris.push(c);
  m.lien = w.lien; m.secteur = w.secteur; m.pente = w.pente;
}

// Les plus posées par le couvreur (affichées en premier)
export const SOUVENT_POSEES = ['WB_LOSANGEE', 'WB_TRADI_12', '1MO', '1PO', '1EM'];

for (const m of MODELES) m.liteauSection = SECTION_LITEAU[m.famille];

export function modele(id) {
  return MODELES.find((m) => m.id === id) || MODELES[0];
}

export function colorisParId(id) {
  for (const m of MODELES) {
    const c = m.coloris.find((c) => c.id === id);
    if (c) return { modele: m, coloris: c };
  }
  return null;
}

// Réglages de calcul par défaut (modifiables dans l'appli, gardés sur le téléphone)
export const REGLAGES_DEFAUT = {
  pertesTuiles: 5, // % de casse et coupes
  pertesTuilesComplexe: 10, // % si noues ou arêtiers
  pertesLiteaux: 10, // % de chutes
  liteauSection: '27 × 40', // repli si la tuile n'a pas de section
  liteauLongueur: 4, // m, longueur d'une botte / pièce
  contreLiteaux: true,
  contreLiteauSection: '27 × 27',
  entraxeChevrons: 0.6, // m
  ecran: true,
  ecranRecouvrement: 10, // %
  ecranRouleau: 75, // m² par rouleau
  chevrons: false, // neuf : chevrons à fournir
  chevronSection: '63 × 75',
  debord: 0.4, // m de débord de toit pour la longueur des chevrons
};

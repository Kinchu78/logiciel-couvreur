import { MODELES, modele, colorisParId, REGLAGES_DEFAUT, SOUVENT_POSEES } from './catalog.js';
import { TYPES_TOIT, TYPES_LUCARNE, TOIT_DEFAUT, deduireToit, geometrieToit, penteMini } from './toit3d.js';
import { Vue3D } from './vue3d.js';
import { calculChantier, calculPan, panValide } from './calc.js';
import { pointDansPolygone } from './geom.js';
import { preparerRendu, composer } from './render.js';
import * as store from './store.js';
import { csvListe, texteListe, pdfChantier, partagerFichier } from './export.js';
import * as detection from './detection.js';
import { pansDepuisFaces, tailleEstimee } from './pans.js';
import { creerPinceau } from './pinceau.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const icone = (n) => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const fmt = (n) => (n === '' || n == null || Number.isNaN(n) ? '' : String(n).replace('.', ','));
const COULEURS = ['#f2a33a', '#3aa7f2', '#7ad14b', '#e65bd0', '#f25b5b', '#5be6d0', '#c9b458'];
const PHOTO_MAX = 1600;

let ch = null; // chantier ouvert
let photo = null; // canvas de la photo (réduite)
let etape = 'photo';
let panActif = 0;
let zoneActive = -1;
let reglages = store.lireReglages(REGLAGES_DEFAUT);
let tuilesPerso = store.lireTuilesPerso();

// ---------- outils ----------
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), ms);
}
const nouvelId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

let minuterie = null;
function sauver() {
  if (!ch) return;
  $('#etat-sauvegarde').textContent = '…';
  clearTimeout(minuterie);
  minuterie = setTimeout(async () => {
    try {
      await store.enregistrerChantier(ch);
      $('#etat-sauvegarde').textContent = 'Enregistré';
    } catch (e) {
      console.error(e);
      $('#etat-sauvegarde').textContent = 'Non enregistré';
    }
  }, 400);
}

function tuileCourante() {
  const m = modele(ch?.modeleId);
  const perso = tuilesPerso[m.id] || {};
  const c = colorisParId(ch?.colorisId);
  return {
    ...m,
    coloris: c && c.modele.id === m.id ? c.coloris.nom : '',
    pureau: num(ch?.pureau) || m.pureau,
    largeurUtile: num(perso.largeurUtile) || m.largeurUtile,
    accessoires: { ...m.accessoires, ...(perso.accessoires || {}) },
    liteauSection: perso.liteauSection || m.liteauSection,
  };
}

// ---------- accueil ----------
async function afficherAccueil() {
  ch = null; photo = null; calques = null;
  $('#vue-chantier').hidden = true;
  $('#vue-accueil').hidden = false;
  history.replaceState(null, '', location.pathname);
  const liste = await store.listerChantiers();
  const ul = $('#liste-chantiers');
  ul.innerHTML = '';
  $('#aucun-chantier').hidden = liste.length > 0;
  for (const c of liste) {
    const li = document.createElement('li');
    li.innerHTML = `${c.vignette ? `<img src="${c.vignette}" alt="">` : `<span class="sans-photo">${icone('toit')}</span>`}
      <div class="infos"><b></b><span></span><span class="tuile"></span></div><button class="suppr" aria-label="Supprimer">${icone('poubelle')}</button>`;
    $('b', li).textContent = c.nom || 'Chantier sans nom';
    $('span', li).textContent = [c.client, new Date(c.modifie || c.cree).toLocaleDateString('fr-FR')].filter(Boolean).join(' · ');
    const col = colorisParId(c.colorisId);
    $('.tuile', li).textContent = col ? `${col.modele.nom} ${col.coloris.nom}` : 'Tuile à choisir';
    li.addEventListener('click', (e) => {
      if (e.target.closest('.suppr')) return;
      ouvrirChantier(c.id);
    });
    $('.suppr', li).addEventListener('click', async () => {
      if (!confirm(`Supprimer le chantier « ${c.nom || 'sans nom'} » ?`)) return;
      await store.supprimerChantier(c.id);
      afficherAccueil();
    });
    ul.appendChild(li);
  }
}

$('#btn-nouveau').addEventListener('click', async () => {
  const c = {
    id: nouvelId(), cree: Date.now(), nom: '', client: '', adresse: '',
    photo: null, vignette: null, pans: [],
    modeleId: MODELES[0].id, colorisId: null, pureau: MODELES[0].pureau,
    lineaires: {}, rendu: { exposition: 1, saturation: 0.9, lumiere: 1 },
  };
  await store.enregistrerChantier(c);
  ouvrirChantier(c.id);
});

async function ouvrirChantier(id) {
  ch = await store.lireChantier(id);
  if (!ch) return afficherAccueil();
  photo = null; calques = null; panActif = 0; zoneActive = -1;
  if (ch.photo) photo = await canvasDepuisBlob(ch.photo);
  $('#vue-accueil').hidden = true;
  $('#vue-chantier').hidden = false;
  $('#ch-nom').value = ch.nom || '';
  $('#ch-client').value = ch.client || '';
  $('#ch-adresse').value = ch.adresse || '';
  majTitre();
  majApercuPhoto();
  history.replaceState(null, '', `#${ch.id}`);
  allerA(photo ? (ch.colorisId && !decoupagePerime() ? 'tuile' : 'pans') : 'photo');
}

$('#btn-retour').addEventListener('click', async () => {
  clearTimeout(minuterie);
  if (ch) await store.enregistrerChantier(ch);
  afficherAccueil();
});

function majTitre() {
  $('#titre-chantier').textContent = ch.nom || 'Nouveau chantier';
}

// ---------- étapes ----------
// étape déjà remplie : son numéro devient une coche
const etapeFaite = {
  photo: () => !!photo,
  pans: () => ch.pans.some((p) => p.coins && (panValide(p) || p.estime || p.plan || p.masque)),
  tuile: () => !!ch.colorisId,
  metre: () => ch.pans.some((p) => num(p.largeurBas) > 0 && num(p.rampant) > 0),
  export: () => false,
};
function majEtapes() {
  $$('#etapes button').forEach((b) => {
    b.classList.toggle('actif', b.dataset.etape === etape);
    b.classList.toggle('fait', b.dataset.etape !== etape && etapeFaite[b.dataset.etape]());
    b.disabled = !photo && (b.dataset.etape === 'pans' || b.dataset.etape === 'tuile');
  });
}
function allerA(e) {
  etape = e;
  majEtapes();
  $$('.etape').forEach((d) => (d.hidden = d.dataset.etape !== e));
  if (pinceau.actif) finRetouche();
  window.scrollTo(0, 0);
  if (e === 'pans') ouvrirPans();
  if (e === 'tuile') ouvrirTuile();
  if (e === 'metre') ouvrirMetre();
  if (e === 'export') ouvrirExport();
}
$$('#etapes button').forEach((b) => b.addEventListener('click', () => allerA(b.dataset.etape)));
$$('.suivant').forEach((b) => b.addEventListener('click', () => allerA(b.dataset.vers)));

// ---------- étape 1 : photo ----------
for (const [sel, cle] of [['#ch-nom', 'nom'], ['#ch-client', 'client'], ['#ch-adresse', 'adresse']]) {
  $(sel).addEventListener('input', (e) => { ch[cle] = e.target.value; majTitre(); sauver(); });
}

async function canvasDepuisBlob(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const s = Math.min(1, PHOTO_MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * s);
    c.height = Math.round(img.naturalHeight * s);
    const cx = c.getContext('2d', { willReadFrequently: true });
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const versBlob = (canvas, q = 0.9) => new Promise((r) => canvas.toBlob(r, 'image/jpeg', q));

$('#ch-photo').addEventListener('change', async (e) => {
  const f = e.target.files?.[0];
  e.target.value = '';
  if (!f) return;
  try {
    const c = await canvasDepuisBlob(f);
    if (ch.pans.length && photo && !confirm('Remplacer la photo ? Les pans placés seront à replacer.')) return;
    photo = c;
    ch.photo = await versBlob(c);
    ch.photoId = nouvelId();
    detectionAuto = true;
    const v = document.createElement('canvas');
    v.width = 160; v.height = Math.round(160 * c.height / c.width);
    v.getContext('2d').drawImage(c, 0, 0, v.width, v.height);
    ch.vignette = v.toDataURL('image/jpeg', 0.7);
    for (const p of ch.pans) { p.coins = null; p.exclusions = []; p.masque = null; p.plan = null; p.estime = null; p.chantier = false; p.retouche = false; }
    ch.pansAvant = null;
    calques = null;
    sauver();
    majApercuPhoto();
    allerA('pans');
  } catch (err) {
    console.error(err);
    toast("Impossible de lire cette photo. Essayez une photo JPEG.");
  }
});

function majApercuPhoto() {
  $('#zone-photo').classList.toggle('compact', !!photo);
  $('#zone-photo b').textContent = photo ? 'Changer la photo' : 'Prendre ou choisir la photo du toit';
  const img = $('#apercu-photo');
  if (photo) { img.src = photo.toDataURL('image/jpeg', 0.8); img.hidden = false; }
  else img.hidden = true;
  $('#btn-vers-pans').hidden = !photo;
  $$('#etapes button').forEach((b) => (b.disabled = !photo && (b.dataset.etape === 'pans' || b.dataset.etape === 'tuile')));
}

// ---------- étape 2 : pans ----------
const editeur = $('#editeur');
const loupe = $('#loupe');
let echelle = 1; // px écran (CSS) par px photo

function coinsParDefaut(forme, decalage = 0) {
  const W = photo.width, H = photo.height, d = decalage * 0.04;
  if (forme === 'triangle') return [[W * (0.5 + d), H * (0.3 + d)], [W * (0.72 + d), H * (0.62 + d)], [W * (0.28 + d), H * (0.62 + d)]];
  return [[W * (0.3 + d), H * (0.3 + d)], [W * (0.7 + d), H * (0.3 + d)], [W * (0.75 + d), H * (0.62 + d)], [W * (0.25 + d), H * (0.62 + d)]];
}

function nouveauPan() {
  const n = ch.pans.length;
  return {
    id: nouvelId(), nom: `Face ${n + 1}`, forme: 'rectangle',
    coins: photo ? coinsParDefaut('rectangle', n) : null,
    largeurBas: '', largeurHaut: '', rampant: '', deduction: '', faitage: true, exclusions: [],
  };
}

function ouvrirPans() {
  if (!photo) return allerA('photo');
  if (!ch.pans.length) { ch.pans.push(nouveauPan()); sauver(); }
  panActif = Math.min(panActif, ch.pans.length - 1);
  const p = ch.pans[panActif];
  if (!p.coins) { p.coins = coinsParDefaut(p.forme, panActif); sauver(); }
  zoneActive = -1;
  dimensionnerEditeur();
  majPanneauPan();
  majAvisDecoupage();
  // nouvelle photo, ou découpage d'une version plus ancienne sans rien de fait à la main : tout se cherche tout seul
  if (detectionAuto || (decoupagePerime() && !dejaRedecoupes.has(ch.id) && !ch.pans.some((p) => p.retouche || p.exclusions?.length || mesuree(p)))) {
    if (detectionEnCours) return; // reprise dès que la recherche en cours est finie
    detectionAuto = false;
    dejaRedecoupes.add(ch.id);
    trouverToutesFaces(true);
  }
}

// Découpage du toit trouvé par une ancienne version de l'appli : la nouvelle trouve souvent mieux
const dejaRedecoupes = new Set(); // une seule reprise automatique par chantier et par ouverture de l'appli
const decoupagePerime = () => ch.pans.some((p) => p.masque) && ch.decoupage !== detection.VERSION_DECOUPAGE;
const mesuree = (p) => num(p.largeurBas) > 0 || num(p.rampant) > 0;

// Sous la photo : proposer de refaire un vieux découpage déjà mesuré ou retouché, ou de revenir au précédent
function majAvisDecoupage() {
  const refaire = decoupagePerime() && !detectionEnCours, revenir = !refaire && !!ch.pansAvant && !detectionEnCours;
  $('#avis-decoupage').hidden = !(refaire || revenir);
  $('#avis-decoupage p').textContent = refaire
    ? 'Ces faces ont été trouvées par une ancienne version de l\'appli. La nouvelle repère mieux le toit entier.'
    : 'Le toit vient d\'être redécoupé.';
  // la proposition se voit sans faire défiler ; le retour en arrière reste plus bas
  if (refaire) $('#outils-detection').before($('#avis-decoupage')); else $('#etat-detection').after($('#avis-decoupage'));
  $('#btn-redecouper').hidden = !refaire;
  $('#btn-revenir').hidden = !revenir;
}

function dimensionnerEditeur() {
  const zone = $('#zone-editeur');
  const largeur = zone.clientWidth || window.innerWidth;
  const hMax = window.innerHeight * 0.62;
  let w = largeur, h = (largeur * photo.height) / photo.width;
  if (h > hMax) { h = hMax; w = (h * photo.width) / photo.height; }
  echelle = w / photo.width;
  const dpr = window.devicePixelRatio || 1;
  editeur.style.width = `${w}px`;
  editeur.style.height = `${h}px`;
  editeur.style.margin = '0 auto';
  editeur.width = Math.round(w * dpr);
  editeur.height = Math.round(h * dpr);
  dessinerEditeur();
}
window.addEventListener('resize', () => { if (etape === 'pans' && photo) dimensionnerEditeur(); });

function tracePoly(ctx, pts) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

function dessinerEditeur() {
  const ctx = editeur.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const s = echelle * dpr;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(photo, 0, 0, editeur.width, editeur.height);
  ctx.setTransform(s, 0, 0, s, 0, 0);
  const lw = 2 / echelle;
  ch.pans.forEach((p, i) => {
    if (!p.coins) return;
    const coul = COULEURS[i % COULEURS.length];
    const peint = pinceau.teinte(p);
    if (peint) {
      ctx.globalAlpha = 0.5; ctx.drawImage(peint, 0, 0, photo.width, photo.height); ctx.globalAlpha = 1;
      return;
    }
    const teinte = p.masque && masqueTeinte(p.masque, coul);
    if (teinte) {
      ctx.globalAlpha = i === panActif ? 0.5 : 0.32;
      ctx.drawImage(teinte, 0, 0, photo.width, photo.height);
      ctx.globalAlpha = 1;
      tracePoly(ctx, p.coins);
    } else {
      tracePoly(ctx, p.coins);
      ctx.fillStyle = coul + (i === panActif ? '55' : '30');
      ctx.fill();
    }
    ctx.lineWidth = lw * (i === panActif ? 1.5 : 1);
    ctx.strokeStyle = coul;
    ctx.stroke();
    for (const [k, ex] of (p.exclusions || []).entries()) {
      tracePoly(ctx, ex);
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fill();
      ctx.setLineDash([6 / echelle, 4 / echelle]);
      ctx.strokeStyle = i === panActif && k === zoneActive ? '#fff' : 'rgba(255,255,255,0.7)';
      ctx.lineWidth = lw; ctx.stroke();
      ctx.setLineDash([]);
    }
    if (i !== panActif) {
      const c = centre(p.coins);
      ctx.font = `${13 / echelle}px system-ui`; ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
      ctx.fillText(p.nom, c[0], c[1]);
    }
  });
  const p = ch.pans[panActif];
  if (!p?.coins || pinceau.actif) return;
  // poignées
  const r = 13 / echelle;
  const libelles = p.forme === 'triangle' ? ['1', '2', '3'] : ['1', '2', '3', '4'];
  p.coins.forEach(([x, y], k) => poignee(ctx, x, y, r, COULEURS[panActif % COULEURS.length], libelles[k]));
  for (const [k, ex] of (p.exclusions || []).entries()) {
    if (k !== zoneActive) continue;
    ex.forEach(([x, y]) => poignee(ctx, x, y, r * 0.75, '#ffffff', ''));
  }
}

function poignee(ctx, x, y, r, coul, txt) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fill();
  ctx.lineWidth = 3 / echelle; ctx.strokeStyle = coul; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, 2 / echelle, 0, Math.PI * 2); ctx.fillStyle = coul; ctx.fill();
  if (txt) {
    ctx.font = `bold ${11 / echelle}px system-ui`; ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
    ctx.fillText(txt, x, y - r - 4 / echelle);
  }
}

const centre = (pts) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];

let glisse = null; // { liste, index, dx, dy }
function pointPhoto(ev) {
  const r = editeur.getBoundingClientRect();
  return [(ev.clientX - r.left) / echelle, (ev.clientY - r.top) / echelle];
}

editeur.addEventListener('pointerdown', (ev) => {
  const [x, y] = pointPhoto(ev);
  if (pinceau.actif) {
    ev.preventDefault();
    if (!pinceau.commencer(x, y)) return;
    editeur.setPointerCapture(ev.pointerId); dessinerEditeur(); afficherLoupe(ev, [x, y]);
    return;
  }
  if (modeTouche === 'toit') { modeTouche = null; detecterToit(x, y); return; }
  const seuil = 26 / echelle;
  const p = ch.pans[panActif];
  const proche = (pts) => {
    let best = -1, d = seuil;
    pts.forEach(([px, py], k) => { const dd = Math.hypot(px - x, py - y); if (dd < d) { d = dd; best = k; } });
    return best;
  };
  if (p?.coins) {
    // poignées de la zone active, puis des coins du pan, puis des autres zones
    if (zoneActive >= 0) {
      const k = proche(p.exclusions[zoneActive]);
      if (k >= 0) return demarrer(ev, p.exclusions[zoneActive], k, x, y);
    }
    const k = proche(p.coins);
    if (k >= 0) return demarrer(ev, p.coins, k, x, y);
    for (const [z, ex] of (p.exclusions || []).entries()) {
      const kk = proche(ex);
      if (kk >= 0 || pointDansPolygone(x, y, ex)) {
        zoneActive = z; majPanneauPan();
        if (kk >= 0) return demarrer(ev, ex, kk, x, y);
        return;
      }
    }
  }
  // toucher un autre pan le sélectionne
  for (let i = ch.pans.length - 1; i >= 0; i--) {
    if (i !== panActif && ch.pans[i].coins && pointDansPolygone(x, y, ch.pans[i].coins)) {
      panActif = i; zoneActive = -1; majPanneauPan(); return;
    }
  }
  if (zoneActive >= 0) { zoneActive = -1; majPanneauPan(); }
});

function demarrer(ev, liste, index, x, y) {
  ev.preventDefault();
  editeur.setPointerCapture(ev.pointerId);
  glisse = { liste, index, dx: liste[index][0] - x, dy: liste[index][1] - y };
  afficherLoupe(ev, liste[index]);
}

editeur.addEventListener('pointermove', (ev) => {
  if (pinceau.actif) {
    if (loupe.hidden) return;
    ev.preventDefault();
    // un doigt rapide saute des points : tous ceux que le téléphone a gardés
    for (const e of ev.getCoalescedEvents?.() || []) pinceau.continuer(...pointPhoto(e));
    pinceau.continuer(...pointPhoto(ev)); dessinerEditeur(); afficherLoupe(ev, pointPhoto(ev));
    return;
  }
  if (!glisse) return;
  ev.preventDefault();
  const [x, y] = pointPhoto(ev);
  const pt = [Math.min(Math.max(x + glisse.dx, 0), photo.width), Math.min(Math.max(y + glisse.dy, 0), photo.height)];
  glisse.liste[glisse.index] = pt;
  dessinerEditeur();
  afficherLoupe(ev, pt);
});
const finGlisse = () => {
  if (pinceau.actif) { loupe.hidden = true; pinceau.terminer(); return; }
  if (!glisse) return;
  glisse = null; loupe.hidden = true; calques = null; if (ch.pans[panActif]) ch.pans[panActif].retouche = true; sauver();
};
editeur.addEventListener('pointerup', finGlisse);
editeur.addEventListener('pointercancel', finGlisse);

function afficherLoupe(ev, [x, y]) {
  loupe.hidden = false;
  const r = editeur.getBoundingClientRect();
  loupe.classList.toggle('droite', ev.clientX - r.left < r.width / 2);
  const ctx = loupe.getContext('2d');
  const Z = 3, L = loupe.width; // zoom ×3 par rapport à l'affichage
  const zoom = (echelle * Z * L) / 120;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, L, L);
  ctx.setTransform(zoom, 0, 0, zoom, L / 2 - x * zoom, L / 2 - y * zoom);
  ctx.drawImage(photo, 0, 0);
  if (pinceau.actif) {
    ctx.globalAlpha = 0.45; for (const q of ch.pans) { const t = pinceau.teinte(q); if (t) ctx.drawImage(t, 0, 0); } ctx.globalAlpha = 1;
    ctx.lineWidth = 2 / zoom; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, pinceau.rayon, 0, Math.PI * 2); ctx.stroke();
    return;
  }
  const p = ch.pans[panActif];
  ctx.lineWidth = 1.5 / zoom;
  ctx.strokeStyle = COULEURS[panActif % COULEURS.length];
  tracePoly(ctx, p.coins); ctx.stroke();
  ctx.strokeStyle = '#fff';
  for (const ex of p.exclusions || []) { tracePoly(ctx, ex); ctx.stroke(); }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(L / 2 - 18, L / 2); ctx.lineTo(L / 2 + 18, L / 2);
  ctx.moveTo(L / 2, L / 2 - 18); ctx.lineTo(L / 2, L / 2 + 18); ctx.stroke();
}

function majPanneauPan() {
  const puces = $('#puces-pans');
  puces.innerHTML = '';
  ch.pans.forEach((p, i) => {
    const b = document.createElement('button');
    b.className = 'puce' + (i === panActif ? ' active' : '');
    b.style.setProperty('--couleur', COULEURS[i % COULEURS.length]);
    b.textContent = p.nom || `Face ${i + 1}`;
    b.onclick = () => {
      panActif = i; zoneActive = -1;
      if (!ch.pans[i].coins) { ch.pans[i].coins = coinsParDefaut(ch.pans[i].forme, i); sauver(); }
      majPanneauPan();
    };
    puces.appendChild(b);
  });
  const ajout = document.createElement('button');
  ajout.className = 'puce ajout'; ajout.textContent = '+ Pan';
  ajout.onclick = () => {
    ch.pans.push(nouveauPan()); panActif = ch.pans.length - 1; zoneActive = -1; calques = null; sauver(); majPanneauPan();
    modeTouche = 'toit';
    etatDetection('Touchez la nouvelle face du toit sur la photo (ou placez les coins à la main).');
  };
  puces.appendChild(ajout);

  const p = ch.pans[panActif];
  $('#reglages-pan').hidden = !p;
  if (!p) return dessinerEditeur();
  $$('#forme-pan button').forEach((b) => b.classList.toggle('actif', b.dataset.forme === p.forme));
  $('#pan-largeur').value = fmt(p.largeurBas);
  $('#pan-largeur-haut').value = fmt(p.largeurHaut);
  $('#pan-rampant').value = fmt(p.rampant);
  $('#pan-nom').value = p.nom || '';
  $('#champ-largeur-haut').hidden = p.forme !== 'trapeze';
  $('#pan-double').checked = !!p.double;
  const est = $('#pan-estime');
  est.hidden = !(p.estime && !panValide(p));
  if (!est.hidden) {
    est.textContent = `Taille estimée d'après les tuiles en place : environ ${fmt(p.estime.largeurBas)} m à l'égout × ${fmt(p.estime.rampant)} m de rampant. `
      + 'Elle sert seulement à poser les tuiles à la bonne taille sur l\'image : mesurez pour le métré.';
  }
  $('#btn-suppr-zone').hidden = zoneActive < 0;
  $('#btn-autre-contour').hidden = !(p.masque && contours.panId === p.id && contours.liste.length > 1);
  $('#btn-effacer-contour').hidden = !p.masque;
  $('#aide-pans').innerHTML = p.forme === 'triangle'
    ? 'Placez <b>1</b> sur la pointe de la croupe, <b>2</b> et <b>3</b> aux coins du bas, côté gouttière (droite, gauche). Une loupe aide à viser.'
    : 'Placez <b>1</b> et <b>2</b> aux coins du haut, au faîtage (gauche, droite), <b>3</b> et <b>4</b> aux coins du bas, côté gouttière (droite, gauche). Une loupe aide à viser.';
  dessinerEditeur();
}

$$('#forme-pan button').forEach((b) => b.addEventListener('click', () => {
  const p = ch.pans[panActif];
  const f = b.dataset.forme;
  if (f === p.forme) return;
  if (f === 'triangle' && p.coins.length === 4) {
    const [a, bb, c, d] = p.coins;
    p.coins = [[(a[0] + bb[0]) / 2, (a[1] + bb[1]) / 2], c, d];
  } else if (f !== 'triangle' && p.coins.length === 3) {
    const [s, c, d] = p.coins;
    const ecart = (c[0] - d[0]) * 0.15;
    p.coins = [[s[0] - ecart, s[1]], [s[0] + ecart, s[1]], c, d];
  }
  if (f === 'trapeze' && !num(p.largeurHaut) && num(p.largeurBas)) p.largeurHaut = Math.round(num(p.largeurBas) * 50) / 100;
  p.forme = f; calques = null; sauver(); majPanneauPan();
}));

for (const [sel, cle] of [['#pan-largeur', 'largeurBas'], ['#pan-largeur-haut', 'largeurHaut'], ['#pan-rampant', 'rampant']]) {
  $(sel).addEventListener('input', (e) => {
    ch.pans[panActif][cle] = num(e.target.value) || ''; calques = null; sauver();
    const p = ch.pans[panActif];
    $('#pan-estime').hidden = !(p.estime && !panValide(p));
  });
}
$('#pan-nom').addEventListener('input', (e) => {
  ch.pans[panActif].nom = e.target.value; sauver();
  const puce = $$('#puces-pans .puce')[panActif]; if (puce) puce.textContent = e.target.value || `Face ${panActif + 1}`;
  dessinerEditeur();
});
$('#pan-double').addEventListener('change', (e) => { ch.pans[panActif].double = e.target.checked; sauver(); });
$('#btn-suppr-zone').addEventListener('click', () => {
  const p = ch.pans[panActif];
  if (zoneActive < 0) return;
  p.exclusions.splice(zoneActive, 1); zoneActive = -1; calques = null; sauver(); majPanneauPan();
});
$('#btn-suppr-pan').addEventListener('click', () => {
  if (!confirm(`Supprimer « ${ch.pans[panActif].nom} » ?`)) return;
  ch.pans.splice(panActif, 1); panActif = Math.max(0, panActif - 1); calques = null; sauver();
  if (!ch.pans.length) ch.pans.push(nouveauPan());
  majPanneauPan();
});

// ---------- détection automatique du toit ----------
let detectionAuto = false;
let modeTouche = null; // 'toit' : le prochain toucher sur la photo lance la détection
let contours = { panId: null, liste: [], index: 0 };
const teintes = new Map();

function masqueTeinte(url, coul) {
  const cle = coul + url.length + url.slice(-40);
  if (teintes.has(cle)) return teintes.get(cle);
  teintes.set(cle, null);
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = photo.width; c.height = photo.height;
    const cx = c.getContext('2d');
    cx.drawImage(img, 0, 0, c.width, c.height);
    cx.globalCompositeOperation = 'source-in';
    cx.fillStyle = coul; cx.fillRect(0, 0, c.width, c.height);
    teintes.set(cle, c);
    if (teintes.size > 40) teintes.delete(teintes.keys().next().value);
    if (etape === 'pans') dessinerEditeur();
  };
  img.src = url;
  return null;
}

function etatDetection(txt, ok = false) {
  const e = $('#etat-detection');
  e.hidden = !txt; e.textContent = txt || ''; e.classList.toggle('ok', ok);
}

let detectionEnCours = false;
const clePhoto = () => ch.photoId || `${ch.id}-${photo.width}x${photo.height}`;
async function analyserPhoto() {
  etatDetection('Analyse de la photo… (quelques secondes la première fois)');
  await detection.analyser(photo, clePhoto());
}

async function detecterToit(x, y, auto = false) {
  if (detectionEnCours) return;
  detectionEnCours = true;
  try {
    await analyserPhoto();
    const W = photo.width, H = photo.height, total = W * H;
    const liste = auto ? await detection.chercherToitAuto(photo) : await detection.chercherFace(photo, x, y);
    if (!liste.length) {
      etatDetection(auto ? 'Touchez le toit sur la photo pour le trouver.' : 'Rien trouvé à cet endroit. Touchez le milieu de la face du toit, ou placez les coins à la main.');
      if (auto) modeTouche = 'toit';
      return;
    }
    let index = liste.choisi;
    if (index == null || index < 0) {
      liste.sort((a, b) => a.aire - b.aire);
      // par défaut : le plus petit contour qui fait au moins 3 % de la photo (la face du toit, pas toute la maison)
      index = liste.findIndex((l) => l.aire > total * 0.03);
      if (index < 0) index = 0;
    }
    const pan = ch.pans[panActif];
    contours = { panId: pan.id, liste, index };
    appliquerContour(pan);
    pan.retouche = !auto;
    etatDetection(auto
      ? 'Toit trouvé automatiquement. Si ce n\'est pas la bonne face, touchez « Trouver une face » puis la face. Vous pouvez ajuster les coins.'
      : 'Face trouvée. Ajustez les coins si besoin, ou essayez « Autre contour ».', true);
  } catch (e) {
    console.error(e);
    etatDetection('La détection automatique ne marche pas sur ce téléphone. Placez les coins à la main.');
  } finally {
    detectionEnCours = false;
  }
}

function appliquerContour(pan) {
  const W = photo.width, H = photo.height;
  const c = contours.liste[contours.index];
  pan.masque = detection.masqueVersDataURL(c.masque, W, H);
  const geo = detection.coinsDepuisMasque(c.masque, W, H);
  if (geo) { pan.forme = geo.forme; pan.coins = geo.coins; }
  if (pan.forme === 'trapeze' && !num(pan.largeurHaut) && num(pan.largeurBas)) pan.largeurHaut = Math.round(num(pan.largeurBas) * 50) / 100;
  pan.plan = null;
  pan.estime = tailleEstimee(photo, pan, c.masque);
  calques = null; sauver(); majPanneauPan();
}

// Un pan encore vide : ni contour, ni mesure
const panVide = (p) => !p.masque && !mesuree(p);

const SAISIES = ['largeurBas', 'largeurHaut', 'rampant', 'deduction', 'double', 'faitage'];
const imageMasque = (url, W, H) => (url ? detection.dataURLVersMasque(url, W, H).catch(() => null) : null);

// Les mesures déjà saisies suivent leur face : même endroit du toit, à peu près la même surface. Une face mesurée qui
// n'a pas d'équivalent n'est pas recopiée au hasard : ses mesures fausseraient le métré.
async function reprendreMesures(anciens, pans) {
  const mesures = anciens.filter(mesuree);
  if (!mesures.length) return 0;
  const W = 200, H = Math.round(200 * photo.height / photo.width), nouveaux = await Promise.all(pans.map((p) => imageMasque(p.masque, W, H)));
  let perdues = 0;
  for (const a of mesures) {
    const m = await imageMasque(a.masque, W, H);
    let mieux = -1, part = 0;
    if (m) nouveaux.forEach((n, k) => {
      let deux = 0, un = 0;
      for (let i = 0; i < W * H; i++) { if (m[i] && n[i]) deux++; if (m[i] || n[i]) un++; }
      if (deux / un > part) { part = deux / un; mieux = k; }
    });
    // photo remplacée : les faces n'ont plus de contour, on suit l'ordre s'il y en a autant
    if (!m && mesures.length === pans.length) { mieux = mesures.indexOf(a); part = 1; }
    if (part < 0.6) { perdues++; continue; }
    for (const c of SAISIES) if (a[c] !== undefined) pans[mieux][c] = a[c];
    if (a.nom && !/^Face \d+$/.test(a.nom)) pans[mieux].nom = a.nom;
  }
  return perdues;
}

// Cherche toutes les faces du toit d'un coup et crée Face 1, Face 2…
async function trouverToutesFaces(auto = false) {
  if (detectionEnCours) return;
  if (!auto && !ch.pans.every(panVide) && !confirm('Remplacer les faces déjà placées par celles trouvées automatiquement ?')) return;
  detectionEnCours = true;
  majAvisDecoupage();
  const chantier = ch, quitte = () => ch !== chantier || $('#vue-chantier').hidden; // chantier refermé pendant la recherche
  let trouve = false, rate = false;
  try {
    await analyserPhoto();
    etatDetection('Recherche de toutes les faces du toit… 0 %');
    const fs = await detection.chercherToutesFaces(photo, (f) => etatDetection(f >= 0.93 ? 'Lecture de la pente de chaque versant… (plus long la première fois)' : `Recherche de toutes les faces du toit… ${Math.round(f * 100)} %`));
    if (fs.some((f) => f.proba >= 0.5)) {
      etatDetection('Estimation de la taille des faces d\'après les tuiles…');
      await new Promise((r) => setTimeout(r, 20));
      const pans = pansDepuisFaces(photo, fs).map((p, k) => ({ ...nouveauPan(), nom: `Face ${k + 1}`, ...p }));
      const anciens = ch.pans, perdues = pans.length && !quitte() ? await reprendreMesures(anciens, pans) : 0;
      if (quitte()) return;
      if (pans.length) {
        ch.pansAvant = anciens.some((p) => !panVide(p)) ? anciens : null;
        ch.decoupage = fs.simplifie ? 0 : detection.VERSION_DECOUPAGE;
        ch.pans = pans; panActif = 0; zoneActive = -1; contours = { panId: null, liste: [], index: 0 };
        calques = null; sauver(); majEtapes();
        if (etape === 'tuile') ouvrirTuile(); else if (etape === 'pans') majPanneauPan();
        trouve = true;
        etatDetection((fs.simplifie ? 'Recherche simplifiée : le téléphone n\'a pas pu charger la recherche complète. Vérifiez la connexion, fermez les autres applis, puis touchez « Trouver toutes les faces ». ' : '')
          + (perdues ? 'Les faces ont changé : reprenez leurs mesures dans le Métré. ' : '')
          + `${pans.length} face${pans.length > 1 ? 's' : ''} trouvée${pans.length > 1 ? 's' : ''}. Si une face n'est pas du toit (mur, cheminée…), choisissez-la puis « Supprimer ce pan ». `
          + (fs.panneaux ? 'Les panneaux solaires et fenêtres de toit restent en place. ' : '')
          + 'Vous pouvez déjà voir le rendu : la taille des tuiles est estimée d\'après celles en place.', !fs.simplifie && !perdues);
      }
    }
  } catch (e) {
    console.error(e);
    rate = true;
  } finally {
    detectionEnCours = false;
    if (!quitte()) majAvisDecoupage();
  }
  if (quitte()) {
    dejaRedecoupes.delete(chantier.id);
    if (ch && etape === 'pans') ouvrirPans();
    return;
  }
  // rien de sûr : on revient à la recherche d'une seule face, sans toucher à ce qui est déjà placé
  if (trouve) return;
  if (ch.pans.some((p) => p.masque)) {
    etatDetection(rate ? 'La recherche n\'a pas pu se faire sur ce téléphone : les faces en place sont gardées. Vérifiez la connexion, puis touchez « Trouver toutes les faces ».'
      : 'Aucun toit trouvé avec certitude : les faces en place sont gardées.');
  } else { ch.decoupage = detection.VERSION_DECOUPAGE; detecterToit(photo.width * 0.5, photo.height * 0.38, true); }
}
$('#btn-redecouper').addEventListener('click', () => trouverToutesFaces(true));
$('#btn-revenir').addEventListener('click', () => {
  // le chantier reste ensuite tel quel : on ne propose plus de le redécouper
  ch.pans = ch.pansAvant; ch.pansAvant = null; ch.decoupage = detection.VERSION_DECOUPAGE;
  panActif = 0; zoneActive = -1; calques = null; contours = { panId: null, liste: [], index: 0 };
  for (const p of ch.pans) p.retouche = true;
  sauver(); majEtapes(); majPanneauPan(); majAvisDecoupage(); etatDetection('');
});

$('#btn-toutes-faces').addEventListener('click', () => trouverToutesFaces());
$('#btn-detecter').addEventListener('click', () => {
  modeTouche = 'toit';
  etatDetection('Touchez le milieu de la face du toit sur la photo.');
});
$('#btn-autre-contour').addEventListener('click', () => {
  const pan = ch.pans[panActif];
  if (contours.panId !== pan.id || contours.liste.length < 2) return;
  contours.index = (contours.index + 1) % contours.liste.length;
  appliquerContour(pan); pan.retouche = true;
  etatDetection(`Contour ${contours.index + 1} sur ${contours.liste.length}.`, true);
});
$('#btn-effacer-contour').addEventListener('click', () => {
  const pan = ch.pans[panActif];
  pan.masque = null; pan.retouche = true; calques = null; sauver(); majPanneauPan();
  etatDetection('Contour effacé : la face suit maintenant les coins placés à la main.');
});

// ---------- retouche au doigt ----------
const pinceau = creerPinceau({
  photo: () => photo, pans: () => ch.pans, choisir: (i) => { panActif = i; }, redessiner: () => { dessinerEditeur(); $('#btn-pinceau-annuler').disabled = !pinceau.annulable; },
  enregistrer: () => { calques = null; for (const p of ch.pans) p.retouche = true; sauver(); }, couleur: (i) => COULEURS[i % COULEURS.length],
  objet: async (couvert, x, y, mode) => {
    await detection.analyser(photo, clePhoto());
    return detection.objetTouche(photo, couvert, x, y, mode);
  },
  dire: (etat) => { $('#aide-pinceau').textContent = DIRE[etat][pinceau.mode]; $('#aide-pinceau').classList.toggle('attend', etat === 'cherche'); $('#btn-pinceau-fin').disabled = etat === 'cherche'; },
});
const DIRE = {
  debut: {
    enlever: 'Touchez la lucarne, la cheminée ou le Velux : son contour est trouvé tout seul et il ne sera pas recouvert. Pour un petit bout, passez le doigt dessus.',
    ajouter: 'Touchez le bout de toit oublié, ou passez le doigt dessus : il sera recouvert.',
  },
  cherche: { enlever: 'Je cherche son contour…', ajouter: 'Je cherche son contour…' },
  trouve: {
    enlever: 'C\'est fait : il ne sera pas recouvert. S\'il en reste un bout, touchez-le aussi.',
    ajouter: 'C\'est fait : il sera recouvert. S\'il en reste un bout, touchez-le aussi.',
  },
  deja: { enlever: 'Cet endroit n\'est déjà pas recouvert.', ajouter: 'Cet endroit est déjà recouvert.' },
  rien: { enlever: 'Contour pas trouvé ici : passez le doigt dessus.', ajouter: 'Contour pas trouvé ici : passez le doigt dessus.' },
};
function majRetouche() {
  $$('#mode-pinceau button').forEach((b) => b.classList.toggle('actif', b.dataset.mode === pinceau.mode));
  $('#aide-pinceau').textContent = DIRE.debut[pinceau.mode]; $('#aide-pinceau').classList.remove('attend'); $('#btn-pinceau-fin').disabled = false;
  $('#btn-pinceau-fin').firstChild.textContent = ch.colorisId ? 'Voir le rendu ' : 'C\'est bon ';
}
async function ouvrirRetouche(mode) {
  modeTouche = null; zoneActive = -1; etatDetection('');
  $('[data-etape="pans"].etape').classList.add('retouche');
  await pinceau.ouvrir(mode); majRetouche();
}
function finRetouche() {
  pinceau.fermer(); loupe.hidden = true;
  $('[data-etape="pans"].etape').classList.remove('retouche');
  if (etape === 'pans') majPanneauPan();
}
for (const [id, mode] of [['#btn-lucarne', 'enlever'], ['#btn-pinceau', 'ajouter']]) $(id).addEventListener('click', () => ouvrirRetouche(mode));
for (const [id, mode] of [['#btn-corriger-lucarne', 'enlever'], ['#btn-corriger', 'ajouter']]) $(id).addEventListener('click', () => { allerA('pans'); ouvrirRetouche(mode); });
$$('#mode-pinceau button').forEach((b) => b.addEventListener('click', () => { pinceau.regler({ mode: b.dataset.mode }); majRetouche(); }));
$('#taille-pinceau').addEventListener('input', (e) => pinceau.regler({ taille: e.target.value / 1000 }));
$('#btn-pinceau-annuler').addEventListener('click', () => pinceau.annuler());
$('#btn-pinceau-fin').addEventListener('click', () => { if (ch.colorisId) allerA('tuile'); else finRetouche(); });

// ---------- étape 3 : tuile et rendu ----------
let calques = null, calquesCle = '';
const canvasAvant = $('#rendu-avant'), canvasApres = $('#rendu-apres');

let filtreFamille = 'toutes', recherche = '';
const sansAccent = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function blocModele(m, ouvert) {
  const bloc = document.createElement('details');
  bloc.className = 'modele';
  bloc.open = ouvert;
  const apercu = m.coloris.slice(0, 5).map((c) => `<img src="textures/${c.id}.jpg" alt="" loading="lazy">`).join('');
  bloc.innerHTML = `<summary><span class="titre-modele"><b>${m.nom}</b> <small>${m.marque}</small><br><small>${m.description}</small></span><span class="mini">${apercu}</span></summary><div class="coloris-liste"></div>`;
  for (const c of m.coloris) {
    const b = document.createElement('button');
    b.className = 'coloris' + (ch.colorisId === c.id ? ' actif' : '');
    b.innerHTML = `<img class="pastille" src="textures/${c.id}.jpg" alt="" loading="lazy">${c.nom}${c.approx ? ' <span class="approx" title="Aperçu approché">≈</span>' : ''}`;
    b.onclick = () => choisirColoris(m, c, b);
    $('.coloris-liste', bloc).appendChild(b);
  }
  return bloc;
}

function construireCatalogue() {
  const cat = $('#catalogue');
  cat.innerHTML = `
    <input type="search" id="cat-recherche" placeholder="Chercher : losangée, plate, Terreal, rouge…" value="">
    <div class="filtres">${[['toutes', 'Toutes'], ['plate', 'Plates'], ['emboitement', 'À emboîtement']]
      .map(([k, t]) => `<button data-famille="${k}" class="${filtreFamille === k ? 'actif' : ''}">${t}</button>`).join('')}</div>
    <div id="cat-liste"></div>`;
  const champ = $('#cat-recherche');
  champ.value = recherche;
  champ.addEventListener('input', () => { recherche = champ.value; remplirListeCatalogue(); });
  $$('.filtres button', cat).forEach((b) => b.addEventListener('click', () => {
    filtreFamille = b.dataset.famille;
    $$('.filtres button', cat).forEach((x) => x.classList.toggle('actif', x === b));
    remplirListeCatalogue();
  }));
  remplirListeCatalogue();
}

function remplirListeCatalogue() {
  const liste = $('#cat-liste');
  liste.innerHTML = '';
  const mots = sansAccent(recherche).split(/\s+/).filter(Boolean);
  const correspond = (m, c) => {
    const t = sansAccent(`${m.nom} ${m.marque} ${m.famille === 'plate' ? 'plate' : 'emboitement mecanique'} ${c ? c.nom : m.coloris.map((x) => x.nom).join(' ')}`);
    return mots.every((w) => t.includes(w));
  };
  const visibles = MODELES.filter((m) => m.coloris.length && (filtreFamille === 'toutes' || m.famille === filtreFamille) && correspond(m));
  const actif = colorisParId(ch.colorisId)?.modele.id;
  const titre = (t) => { const h = document.createElement('h3'); h.className = 'cat-titre'; h.textContent = t; liste.appendChild(h); };
  if (!visibles.length) {
    liste.innerHTML = '<p class="aide">Aucune tuile ne correspond. Essayez un autre mot.</p>';
    return;
  }
  const filtre = mots.length > 0;
  if (filtre) {
    titre(`${visibles.length} modèle${visibles.length > 1 ? 's' : ''}`);
    for (const m of visibles) {
      const b = blocModele(m, true);
      // dans un modèle trouvé par son nom on garde tous les coloris, sinon seulement ceux qui correspondent
      if (!mots.every((w) => sansAccent(`${m.nom} ${m.marque} ${m.famille === 'plate' ? 'plate' : 'emboitement mecanique'}`).includes(w))) {
        $$('.coloris', b).forEach((x, i) => { if (!correspond(m, m.coloris[i])) x.hidden = true; });
      }
      liste.appendChild(b);
    }
  } else {
    const souvent = SOUVENT_POSEES.map((id) => visibles.find((m) => m.id === id)).filter(Boolean);
    if (souvent.length) {
      titre('Les plus posées');
      for (const m of souvent) liste.appendChild(blocModele(m, m.id === actif));
    }
    for (const marque of [...new Set(visibles.map((m) => m.marque))].sort()) {
      const ms = visibles.filter((m) => m.marque === marque && !SOUVENT_POSEES.includes(m.id));
      if (!ms.length) continue;
      titre(marque);
      for (const m of ms) liste.appendChild(blocModele(m, m.id === actif));
    }
  }
  const p = document.createElement('p');
  p.className = 'aide';
  const autres = MODELES.filter((m) => !m.coloris.length).map((m) => m.nom).join(', ');
  p.innerHTML = `≈ : aperçu approché, fait avec le motif d'un coloris voisin (ou d'une tuile proche) remis à la bonne couleur.<br>`
    + `Sans photo de rendu (calcul seulement, dans le Métré) : ${autres}.<br>`
    + `Photos et fiches : Terreal, Koramic et Aléonard (wienerberger.fr), modèles vendus dans les Yvelines et le Val-d'Oise.`;
  liste.appendChild(p);
}

function choisirColoris(m, c, bouton) {
  if (ch.modeleId !== m.id) { ch.modeleId = m.id; ch.pureau = m.pureau; }
  ch.colorisId = c.id;
  sauver();
  $$('#catalogue .coloris').forEach((x) => x.classList.remove('actif'));
  bouton?.classList.add('actif');
  lancerRendu();
}

function ouvrirTuile() {
  if (!photo) return allerA('photo');
  construireCatalogue();
  canvasAvant.width = photo.width; canvasAvant.height = photo.height;
  canvasAvant.getContext('2d').drawImage(photo, 0, 0);
  if (!calques) { canvasApres.width = photo.width; canvasApres.height = photo.height; canvasApres.getContext('2d').drawImage(photo, 0, 0); }
  const r = ch.rendu || {};
  $('#r-expo').value = Math.round((r.exposition ?? 1) * 100);
  $('#r-sat').value = Math.round((r.saturation ?? 0.9) * 100);
  $('#r-lum').value = Math.round((r.lumiere ?? 1) * 100);
  majMode();
  majSorties();
  if (ch.colorisId) lancerRendu();
  else $('#aide-rendu').textContent = 'Choisissez une tuile et un coloris ci-dessous.';
}

// pose (par défaut) : toutes les tuiles sont neuves, dessinées rang par rang avec la forme de la tuile choisie ;
// couleur : on garde les tuiles en place et on change seulement leur couleur
function majMode() {
  const mode = ch.rendu && ch.rendu.mode === 'couleur' ? 'couleur' : 'pose';
  $$('#mode-rendu button').forEach((b) => b.classList.toggle('actif', b.dataset.mode === mode));
  $('#aide-mode').textContent = mode === 'pose'
    ? 'Toutes les tuiles sont remplacées par la tuile choisie, posée rang par rang.'
    : 'Les tuiles d\'aujourd\'hui restent en place, seule leur couleur change.'
      + (ch.pans.some((p) => p.chantier) ? ' Sur les parties en chantier (liteaux à nu), la tuile est toujours dessinée rang par rang.' : '');
}
$$('#mode-rendu button').forEach((b) => b.addEventListener('click', () => {
  ch.rendu = { ...(ch.rendu || {}), mode: b.dataset.mode }; sauver(); majMode();
  if (calques) composer(calques, ch.rendu, canvasApres);
}));

function cleRendu() {
  const t = tuileCourante();
  return JSON.stringify([ch.id, ch.colorisId, t.pureau, t.largeurUtile, photo.width, ch.pans.map((p) => [p.id, p.forme, p.coins, p.largeurBas, p.largeurHaut, p.rampant, p.estime, p.exclusions, p.faitage, p.masque ? p.masque.length + p.masque.slice(-60) : 0, p.chantier, p.plan])]);
}

// Pour l'image : les mesures saisies, sinon la taille estimée d'après les tuiles en place
const panEstime = (p) => !panValide(p) && p.estime;
const pansRendables = () => ch.pans.filter((p) => p.coins && (panValide(p) || p.estime || p.plan)).map((p) => (panEstime(p)
  ? { ...p, largeurBas: p.estime.largeurBas, largeurHaut: p.estime.largeurHaut || '', rampant: p.estime.rampant }
  : { ...p, mesure: panValide(p), largeurBas: num(p.largeurBas), largeurHaut: num(p.largeurHaut), rampant: num(p.rampant) }));

async function assurerRendu() {
  if (!photo || !ch.colorisId) return false;
  const pans = pansRendables();
  if (!pans.length) return false;
  const cle = cleRendu();
  if (!calques || calquesCle !== cle) {
    calques = await preparerRendu(photo, pans, tuileCourante(), ch.colorisId);
    calquesCle = cle;
  }
  composer(calques, ch.rendu || {}, canvasApres);
  return true;
}

let renduEnCours = null;
async function lancerRendu() {
  const sansDim = ch.pans.filter((p) => p.coins && !panValide(p) && !p.estime && !p.plan);
  const estimes = ch.pans.filter((p) => p.coins && panEstime(p));
  const aide = $('#aide-rendu');
  if (!pansRendables().length) {
    aide.innerHTML = '<span class="alerte">Saisissez la largeur et le rampant de chaque pan (étape 2) : ils servent à mettre les tuiles à la bonne taille.</span>';
    return;
  }
  aide.textContent = [
    sansDim.length ? `${sansDim.map((p) => p.nom).join(', ')} : dimensions manquantes, pan non rendu.` : '',
    estimes.length ? `${estimes.map((p) => p.nom).join(', ')} : taille des tuiles estimée d'après celles en place (saisissez les mesures pour plus de justesse).` : '',
    ch.pans.some((p) => p.chantier) ? 'Toit en chantier (liteaux à nu) : les nouvelles tuiles y sont dessinées rang par rang, piles de tuiles et échelle comprises.' : '',
  ].filter(Boolean).join(' ');
  $('#attente').hidden = false;
  await new Promise((r) => setTimeout(r, 30));
  const tache = (renduEnCours = (async () => {
    try { await assurerRendu(); }
    catch (e) { console.error(e); toast('Le rendu a échoué : ' + e.message); }
  })());
  await tache;
  if (renduEnCours === tache) $('#attente').hidden = true;
}

function majSorties() {
  $$('.reglages-rendu input[type=range]').forEach((i) => (i.nextElementSibling.textContent = `${i.value} %`));
}
let minuterieCompo = null;
for (const [sel, cle] of [['#r-expo', 'exposition'], ['#r-sat', 'saturation'], ['#r-lum', 'lumiere']]) {
  $(sel).addEventListener('input', (e) => {
    ch.rendu = { ...(ch.rendu || {}), [cle]: e.target.value / 100 };
    majSorties(); sauver();
    if (!calques) return;
    cancelAnimationFrame(minuterieCompo);
    minuterieCompo = requestAnimationFrame(() => composer(calques, ch.rendu, canvasApres));
  });
}
$('#btn-reset-rendu').addEventListener('click', () => {
  ch.rendu = { exposition: 1, saturation: 0.9, lumiere: 1, mode: (ch.rendu && ch.rendu.mode) || 'pose' }; sauver(); ouvrirTuile();
});

// curseur avant/après
const comparateur = $('#comparateur');
let compareActif = false;
function placerSeparateur(ev) {
  const r = comparateur.getBoundingClientRect();
  const pc = Math.min(Math.max((ev.clientX - r.left) / r.width, 0), 1) * 100;
  $('#avant-clip').style.clipPath = `inset(0 ${100 - pc}% 0 0)`;
  $('#separateur').style.left = `${pc}%`;
}
comparateur.addEventListener('pointerdown', (ev) => { compareActif = true; comparateur.setPointerCapture(ev.pointerId); placerSeparateur(ev); });
comparateur.addEventListener('pointermove', (ev) => { if (compareActif) placerSeparateur(ev); });
comparateur.addEventListener('pointerup', () => (compareActif = false));
comparateur.addEventListener('pointercancel', () => (compareActif = false));

const nomFichier = (suffixe, ext) => `${(ch.nom || 'chantier').replace(/[^\p{L}\p{N}]+/gu, '_')}_${suffixe}.${ext}`;

$('#btn-img-apres').addEventListener('click', async () => {
  if (!(await assurerRendu())) return toast("Choisissez d'abord une tuile.");
  await partagerFichier(await versBlob(canvasApres, 0.92), nomFichier('apres', 'jpg'));
});
$('#btn-img-duo').addEventListener('click', async () => {
  if (!(await assurerRendu())) return toast("Choisissez d'abord une tuile.");
  const W = photo.width, H = photo.height, vertical = W > H;
  const c = document.createElement('canvas');
  const bandeau = Math.round(Math.max(W, H) * 0.045);
  c.width = vertical ? W : W * 2 + 8;
  c.height = vertical ? H * 2 + 8 + bandeau : H + bandeau;
  const cx = c.getContext('2d');
  cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height);
  cx.drawImage(photo, 0, 0);
  cx.drawImage(canvasApres, vertical ? 0 : W + 8, vertical ? H + 8 : 0);
  const etiquette = (t, x, y) => {
    cx.font = `bold ${bandeau * 0.6}px system-ui`;
    const w = cx.measureText(t).width + bandeau * 0.6;
    cx.fillStyle = 'rgba(0,0,0,.6)'; cx.fillRect(x, y, w, bandeau);
    cx.fillStyle = '#fff'; cx.fillText(t, x + bandeau * 0.3, y + bandeau * 0.72);
  };
  etiquette('AVANT', 10, 10);
  etiquette('APRÈS', (vertical ? 0 : W + 8) + 10, (vertical ? H + 8 : 0) + 10);
  const t = tuileCourante();
  cx.fillStyle = '#23272B';
  cx.font = `${bandeau * 0.5}px system-ui`;
  cx.fillText(`${t.marque} ${t.nom} ${t.coloris} · simulation AvanToit`, 10, c.height - bandeau * 0.3);
  await partagerFichier(await versBlob(c, 0.9), nomFichier('avant_apres', 'jpg'));
});

// ---------- étape 4 : métré ----------
function ouvrirMetre() {
  const sel = $('#m-modele');
  sel.innerHTML = [...new Set(MODELES.map((m) => m.marque))].sort().map((mq) => `<optgroup label="${mq}">${
    MODELES.filter((m) => m.marque === mq).sort((a, b) => a.nom.localeCompare(b.nom)).map((m) => `<option value="${m.id}">${m.nom}</option>`).join('')}</optgroup>`).join('');
  sel.value = ch.modeleId;
  remplirTuile();
  // anciens chantiers : une seule longueur de rives
  if (num(ch.lineaires?.rives) && !num(ch.lineaires?.rivesG) && !num(ch.lineaires?.rivesD)) {
    const r = num(ch.lineaires.rives) / 2;
    ch.lineaires = { ...ch.lineaires, rivesG: r, rivesD: r, rives: '' };
  }
  $$('[data-lin]').forEach((i) => (i.value = fmt(ch.lineaires?.[i.dataset.lin] ?? '')));
  $$('[data-opt]').forEach((i) => (i.value = fmt(ch.options?.[i.dataset.opt] ?? '')));
  $('#m-type-rive').value = ch.options?.typeRive || 'rabat';
  $$('[data-reg]').forEach((i) => {
    const v = reglages[i.dataset.reg];
    if (i.type === 'checkbox') i.checked = !!v; else i.value = typeof v === 'number' ? fmt(v) : v;
  });
  construirePansMetre();
  majResultat();
}

function remplirTuile() {
  const t = tuileCourante();
  const m = modele(ch.modeleId);
  $('#m-pureau').value = fmt(t.pureau);
  $('#m-largeur-utile').value = fmt(t.largeurUtile);
  $('#liste-pureaux').innerHTML = m.pureauOptions.map((p) => `<option value="${fmt(p)}">`).join('');
  $$('[data-acc]').forEach((i) => (i.value = fmt(t.accessoires[i.dataset.acc])));
  $('#m-liteau-section').value = t.liteauSection;
  const parM2 = m.parM2?.[t.pureau];
  const plage = `pureau ${fmt(m.pureauMin)} à ${fmt(m.pureauMax)} cm`;
  const dens = Math.round(10000 / (t.pureau * t.largeurUtile) * 10) / 10;
  let info = `${m.description}. Fiche : ${plage}${parM2 ? `, ${parM2} tuiles/m² à ${fmt(t.pureau)} cm` : ''}. Calcul : ${fmt(dens)} tuiles/m².`;
  if (t.pureau < m.pureauMin || t.pureau > m.pureauMax) info += ' ⚠ Pureau hors de la fiche.';
  if (m.aVerifier) info += ` (${m.aVerifier})`;
  $('#m-info-tuile').textContent = info;
}

$('#m-modele').addEventListener('change', (e) => {
  const m = modele(e.target.value);
  ch.modeleId = m.id; ch.pureau = m.pureau;
  const c = colorisParId(ch.colorisId);
  if (c && c.modele.id !== m.id) { ch.colorisId = null; calques = null; }
  sauver(); remplirTuile(); majResultat();
});
$('#m-pureau').addEventListener('input', (e) => { ch.pureau = num(e.target.value) || ''; calques = null; sauver(); remplirInfo(); });
$('#m-largeur-utile').addEventListener('input', (e) => {
  const id = ch.modeleId;
  tuilesPerso[id] = { ...(tuilesPerso[id] || {}), largeurUtile: num(e.target.value) || undefined };
  store.enregistrerTuilesPerso(tuilesPerso); calques = null; remplirInfo();
});
function remplirInfo() {
  // met à jour l'info sans écraser le champ en cours de saisie
  const actif = document.activeElement;
  const v = actif?.value;
  remplirTuile();
  if (actif && v !== undefined) actif.value = v;
  majResultat();
}
$$('[data-acc]').forEach((i) => i.addEventListener('input', () => {
  const id = ch.modeleId;
  const perso = tuilesPerso[id] || {};
  perso.accessoires = { ...(perso.accessoires || {}), [i.dataset.acc]: num(i.value) };
  tuilesPerso[id] = perso;
  store.enregistrerTuilesPerso(tuilesPerso); majResultat();
}));
$('#btn-reset-tuile').addEventListener('click', () => {
  delete tuilesPerso[ch.modeleId];
  store.enregistrerTuilesPerso(tuilesPerso);
  ch.pureau = modele(ch.modeleId).pureau; calques = null; sauver();
  remplirTuile(); majResultat();
});
$('#m-liteau-section').addEventListener('input', (e) => {
  const id = ch.modeleId;
  tuilesPerso[id] = { ...(tuilesPerso[id] || {}), liteauSection: e.target.value.trim() || undefined };
  store.enregistrerTuilesPerso(tuilesPerso); majResultat();
});
$('#m-type-rive').addEventListener('change', (e) => {
  ch.options = { ...(ch.options || {}), typeRive: e.target.value }; sauver(); majResultat();
});
$$('[data-opt]').forEach((i) => i.addEventListener('input', () => {
  ch.options = { ...(ch.options || {}), [i.dataset.opt]: num(i.value) || '' }; sauver(); majResultat();
}));
$$('[data-lin]').forEach((i) => i.addEventListener('input', () => {
  ch.lineaires = { ...(ch.lineaires || {}), [i.dataset.lin]: num(i.value) || '' }; sauver(); majResultat();
}));
$$('[data-reg]').forEach((i) => i.addEventListener(i.type === 'checkbox' ? 'change' : 'input', () => {
  const k = i.dataset.reg;
  reglages[k] = i.type === 'checkbox' ? i.checked : (typeof REGLAGES_DEFAUT[k] === 'number' ? num(i.value) : i.value);
  store.enregistrerReglages(reglages); majResultat();
}));

function construirePansMetre() {
  const zone = $('#m-pans');
  zone.innerHTML = '';
  ch.pans.forEach((p, i) => {
    const d = document.createElement('div');
    d.className = 'carte-pan';
    d.style.setProperty('--couleur', COULEURS[i % COULEURS.length]);
    d.innerHTML = `
      <div class="ligne-titre"><b></b>
        <select data-k="forme"><option value="rectangle">Rectangle</option><option value="trapeze">Trapèze</option><option value="triangle">Croupe</option></select></div>
      <div class="grille-3">
        <label class="champ">Largeur à l'égout (m)<input data-k="largeurBas" type="text" inputmode="decimal"></label>
        <label class="champ" ${p.forme === 'trapeze' ? '' : 'hidden'}>Largeur en haut (m)<input data-k="largeurHaut" type="text" inputmode="decimal"></label>
        <label class="champ">Rampant (m)<input data-k="rampant" type="text" inputmode="decimal"></label>
        <label class="champ">À déduire (m²)<input data-k="deduction" type="text" inputmode="decimal"></label>
      </div>
      <label class="case"><input type="checkbox" data-double> Face identique de l'autre côté (×2)</label>
      <div class="resume"></div>`;
    $('b', d).textContent = p.nom || `Face ${i + 1}`;
    $('[data-k=forme]', d).value = p.forme;
    const dbl = $('[data-double]', d);
    dbl.checked = !!p.double;
    dbl.addEventListener('change', () => { p.double = dbl.checked; sauver(); majResultat(); });
    $$('input[data-k]', d).forEach((inp) => {
      inp.value = fmt(p[inp.dataset.k]);
      inp.addEventListener('input', () => { p[inp.dataset.k] = num(inp.value) || ''; calques = null; sauver(); majResultat(); });
    });
    $('[data-k=forme]', d).addEventListener('change', (e) => {
      const f = e.target.value;
      if (p.coins && (f === 'triangle') !== (p.forme === 'triangle')) {
        p.coins = photo ? coinsParDefaut(f, i) : null; p.exclusions = [];
        toast('Pensez à replacer les coins de ce pan sur la photo.');
      }
      if (f === 'trapeze' && !num(p.largeurHaut) && num(p.largeurBas)) p.largeurHaut = Math.round(num(p.largeurBas) * 50) / 100;
      p.forme = f; calques = null; sauver(); construirePansMetre(); majResultat();
    });
    zone.appendChild(d);
  });
}
$('#m-ajout-pan').addEventListener('click', () => {
  const p = nouveauPan(); p.coins = null;
  ch.pans.push(p); sauver(); construirePansMetre(); majResultat();
});

// ---------- toit en 3D ----------
let vue3d = null, minuterie3D = null;
const pansNum = () => ch.pans.map((p) => ({ ...p, largeurBas: num(p.largeurBas), largeurHaut: num(p.largeurHaut), rampant: num(p.rampant) }));
const toitCourant = () => ch.toit || deduireToit(pansNum());
const options = (l) => Object.entries(l).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
$('#t-type').innerHTML = options(TYPES_TOIT);
$('[data-toit-choix=typeLucarne]').innerHTML = options(TYPES_LUCARNE);
$$('#t-compteurs [data-compte]').forEach((d) => {
  d.insertAdjacentHTML('beforeend', '<div class="pas"><button data-pas="-1" aria-label="Enlever">−</button><b>0</b><button data-pas="1" aria-label="Ajouter">+</button></div>');
  $$('button', d).forEach((b) => b.addEventListener('click', () => {
    const k = d.dataset.compte, max = { cheminees: 4, panneaux: 24 }[k] || 12;
    changerToit(k, Math.min(max, Math.max(0, num(toitCourant()[k]) + Number(b.dataset.pas))));
  }));
});

function remplirToit() {
  const t = { ...TOIT_DEFAUT, ...toitCourant() };
  $('#t-type').value = t.type;
  $$('[data-toit]').forEach((i) => { if (document.activeElement !== i) i.value = fmt(t[i.dataset.toit]); });
  $$('[data-toit-choix]').forEach((i) => (i.value = t[i.dataset.toitChoix]));
  $$('#carte-3d [data-pour]').forEach((d) => (d.hidden = d.dataset.pour !== t.type));
  $$('#t-compteurs [data-compte]').forEach((d) => {
    const n = num(t[d.dataset.compte]);
    $('b', d).textContent = n;
    d.classList.toggle('present', n > 0);
    $('[data-pas="-1"]', d).disabled = n <= 0;
  });
  $('#t-lucarne').hidden = !(num(t.lucarnes) > 0);
  $('#t-largeur-lib').textContent = { appentis: 'Avancée du toit (m)', '4pans': 'Largeur côté croupe (m)' }[t.type] || 'Largeur du pignon (m)';
  $('#t-rampant-lib').textContent = t.type === 'brisis' ? 'Rampant du haut, terrasson (m)' : 'Rampant (m)';
}
function changerToit(k, v) {
  const avant = toitCourant(), t = { ...avant, [k]: v };
  // une mesure saisie : la pente n'est plus une supposition
  if (['longueur', 'largeur', 'rampant'].includes(k)) t.supposition = false;
  if (k === 'type' && v === 'brisis' && avant.type !== 'brisis') {
    // le rampant saisi allait de l'égout au faîtage : on propose un terrasson à 30° au-dessus du brisis
    t.rampantBrisis = num(t.rampantBrisis) || TOIT_DEFAUT.rampantBrisis;
    const reste = num(t.largeur) / 2 - t.rampantBrisis * Math.cos(((num(t.penteBrisis) || TOIT_DEFAUT.penteBrisis) * Math.PI) / 180);
    t.rampantDroit = t.rampant;
    if (reste > 0.5) t.rampant = Math.round((reste / Math.cos(Math.PI / 6)) * 100) / 100;
  }
  if (k === 'type' && (v === 'appentis') !== (avant.type === 'appentis')) {
    // un seul pan couvre toute la largeur, deux pans la partagent : même pente, largeur doublée ou moitié
    const l = num(t.largeur) * (v === 'appentis' ? 0.5 : 2);
    if (l > 0) t.largeur = Math.round(l * 100) / 100;
  }
  if (k === 'type' && v !== 'brisis' && avant.type === 'brisis' && num(t.rampantDroit)) t.rampant = t.rampantDroit;
  if (k === 'type' && v === 'L' && !num(t.aileLargeur)) {
    t.aileLargeur = Math.round(Math.min(num(t.largeur) * 0.75, num(t.longueur) * 0.5) * 10) / 10 || TOIT_DEFAUT.aileLargeur;
  }
  ch.toit = t;
  sauver(); majToit3D();
}
$('#t-type').addEventListener('change', (e) => changerToit('type', e.target.value));
$$('[data-toit]').forEach((i) => i.addEventListener('input', () => changerToit(i.dataset.toit, num(i.value) || (/^\s*0/.test(i.value) ? 0 : ''))));
$$('[data-toit-choix]').forEach((i) => i.addEventListener('change', () => changerToit(i.dataset.toitChoix, i.value)));
$('#t-depuis-faces').addEventListener('click', () => { ch.toit = null; sauver(); majToit3D(); toast('Toit repris des faces saisies.'); });
$('#t-vers-metre').addEventListener('click', () => {
  const g = geometrieToit(toitCourant());
  if (g.erreur) return toast(g.erreur);
  ch.lineaires = { ...(ch.lineaires || {}), ...g.lineaires };
  $$('[data-lin]').forEach((i) => (i.value = fmt(ch.lineaires?.[i.dataset.lin] ?? '')));
  sauver(); majResultat();
  $('[data-lin=faitage]').scrollIntoView({ behavior: 'smooth', block: 'center' });
  toast('Longueurs reprises du toit en 3D.');
});
$$('#t-vues button').forEach((b) => b.addEventListener('click', () => {
  $$('#t-vues button').forEach((x) => x.classList.toggle('actif', x === b));
  vue3d?.cadrer(b.dataset.vue);
}));
$('#t-plein').addEventListener('click', () => {
  const plein = $('#vue3d').classList.toggle('plein');
  document.body.classList.toggle('fige', plein);
  $('#t-plein').setAttribute('aria-label', plein ? 'Quitter le plein écran' : 'Plein écran');
});

function tuile3D() {
  const t = tuileCourante();
  return { colorisId: colorisParId(ch.colorisId) ? ch.colorisId : null, pureau: t.pureau / 100, largeurUtile: t.largeurUtile / 100 };
}

function majToit3D() {
  if (etape !== 'metre') return;
  remplirToit();
  clearTimeout(minuterie3D);
  minuterie3D = setTimeout(async () => {
    const toit = toitCourant();
    const g = geometrieToit(toit);
    const info = $('#t-info');
    const chiffres = $('#t-chiffres');
    chiffres.hidden = !!g.erreur;
    if (g.erreur) { info.innerHTML = `<span class="alerte">${g.erreur}</span>`; }
    else {
      const l = g.lineaires, mini = penteMini(tuileCourante());
      chiffres.innerHTML = `<div><b>${g.penteBrisis ? `${g.penteBrisis}°/${g.pente}°` : `${g.pente}°`}</b><span>${g.penteBrisis ? 'brisis / terrasson' : 'de pente'}</span></div>
        <div><b>${fmt(g.h)}</b><span>m de haut</span></div><div><b>${fmt(Math.round(g.surface * 10) / 10)}</b><span>m² de toiture</span></div>`;
      const parts = [['Faîtage', l.faitage], ['arêtiers', l.aretiers], ['noues', l.noues], ['rives gauches', l.rivesG], ['rives droites', l.rivesD], ['égout', l.egout]].filter(([, v]) => v > 0);
      let txt = `${parts.map(([n, v]) => `${n} ${fmt(v)} m`).join(' · ')}.`;
      if (mini && g.pente < mini) txt += `<br><b>⚠ Pente sous le minimum de la fiche (${mini}°) : vérifier la tuile ou la pose.</b>`;
      if (g.enTrop) txt += `<br>Plus de place sur le toit : ${g.enTrop} élément${g.enTrop > 1 ? 's' : ''} non dessiné${g.enTrop > 1 ? 's' : ''}.`;
      if (toit.supposition) txt += '<br>Largeur pas encore mesurée : pente de 40° supposée. Saisissez la vraie largeur pour avoir la bonne pente.';
      info.innerHTML = txt;
    }
    try {
      vue3d ||= new Vue3D($('#vue3d'));
      await vue3d.afficher(g, tuile3D());
    } catch (e) {
      console.error(e);
      $('#vue3d').innerHTML = '<p class="aide" style="padding:12px">Vue 3D indisponible sur ce téléphone.</p>';
      $('#t-vues').hidden = true;
    }
  }, 250);
}

function resultatCourant() {
  const pans = ch.pans.map((p) => ({ ...p, largeurBas: num(p.largeurBas), largeurHaut: num(p.largeurHaut), rampant: num(p.rampant), deduction: num(p.deduction) }));
  return calculChantier(pans, tuileCourante(), ch.lineaires || {}, reglages, ch.options || {});
}

function majResultat() {
  majToit3D();
  const t = tuileCourante();
  // résumé par pan
  $$('#m-pans .carte-pan').forEach((d, i) => {
    const p = ch.pans[i];
    const pp = { ...p, largeurBas: num(p.largeurBas), largeurHaut: num(p.largeurHaut), rampant: num(p.rampant), deduction: num(p.deduction) };
    $('.resume', d).textContent = panValide(pp)
      ? (() => { const r = calculPan(pp, t, reglages); return `${fmt(r.surface)} m² · ${r.rangs} rangées · ${r.tuilesBrut} tuiles · ${fmt(r.liteauxMl)} m de liteaux${p.double ? " · compté 2 fois" : ""}`; })()
      : 'Saisissez la largeur à l\'égout et le rampant.';
  });
  const zone = $('#m-resultat');
  if (!(t.pureau > 0) || !(t.largeurUtile > 0)) { zone.innerHTML = '<p class="alerte">Pureau ou largeur utile manquant.</p>'; return; }
  const r = resultatCourant();
  if (!r.pans.length) { zone.innerHTML = '<p class="alerte">Saisissez les dimensions d\'au moins un pan.</p>'; return; }
  let html = `<div class="chiffres"><div><b>${fmt(r.surface)}</b><span>m² de toiture</span></div>
    <div><b>${r.rangs}</b><span>rangées</span></div><div><b>${r.tuiles}</b><span>tuiles (pertes incl.)</span></div></div>
    <table class="tableau"><tbody>`;
  let cat = '';
  for (const l of r.lignes) {
    if (l.categorie !== cat) { cat = l.categorie; html += `<tr class="cat"><td colspan="2">${cat}</td></tr>`; }
    html += `<tr><td>${echapper(l.designation)}<span class="detail">${echapper(l.detail)}</span></td><td class="q">${fmt(l.quantite)} ${l.unite}</td></tr>`;
  }
  html += '</tbody></table>';
  if (!num(ch.lineaires?.faitage) && !num(ch.lineaires?.rivesG) && !num(ch.lineaires?.rivesD) && !num(ch.lineaires?.egout)) {
    html += '<p class="aide">Ajoutez les longueurs de faîtage, rives et égout pour compter les accessoires.</p>';
  }
  zone.innerHTML = html;
}
const echapper = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- étape 5 : export ----------
function ouvrirExport() {
  const r = resultatCourant();
  $('#apercu-liste').textContent = r.lignes.length ? texteListe(r) : 'Rien à exporter : saisissez les dimensions des pans (étape 4).';
}
const libelleTuile = () => { const t = tuileCourante(); return `Tuile : ${t.marque} ${t.nom}${t.coloris ? ' ' + t.coloris : ''}, pureau ${fmt(t.pureau)} cm`; };

$('#btn-csv').addEventListener('click', async () => {
  const r = resultatCourant();
  if (!r.lignes.length) return toast('Saisissez d\'abord les dimensions des pans.');
  await partagerFichier(new Blob([csvListe(r)], { type: 'text/csv;charset=utf-8' }), nomFichier('materiaux', 'csv'));
});
$('#btn-copier').addEventListener('click', async () => {
  const r = resultatCourant();
  if (!r.lignes.length) return toast('Saisissez d\'abord les dimensions des pans.');
  try { await navigator.clipboard.writeText(texteListe(r)); toast('Liste copiée.'); }
  catch { toast('Copie impossible : sélectionnez le texte ci-dessous.'); }
});
$('#btn-pdf').addEventListener('click', async (e) => {
  const r = resultatCourant();
  if (!r.lignes.length) return toast('Saisissez d\'abord les dimensions des pans.');
  const b = e.currentTarget; b.disabled = true; const txt = b.innerHTML; b.textContent = 'Préparation du PDF…';
  try {
    let avant = null, apres = null;
    if (photo && ch.colorisId) {
      try { if (await assurerRendu()) { avant = photo; apres = canvasApres; } } catch (err) { console.error(err); }
    }
    const blob = await pdfChantier({ chantier: ch, tuileLibelle: libelleTuile(), resultat: r, avant, apres });
    await partagerFichier(blob, nomFichier('materiaux', 'pdf'));
  } catch (err) {
    console.error(err); toast('PDF impossible : ' + err.message);
  } finally { b.disabled = false; b.innerHTML = txt; }
});

// ---------- démarrage ----------
(async () => {
  const id = location.hash.slice(1);
  if (id && (await store.lireChantier(id))) ouvrirChantier(id);
  else afficherAccueil();
})();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

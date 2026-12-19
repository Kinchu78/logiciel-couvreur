// Sauvegarde des chantiers sur le téléphone (IndexedDB). Rien n'est envoyé sur internet.

const DB = 'avantoit';
const STORE = 'chantiers';

function ouvrir() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await ouvrir();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const res = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(res?.result ?? res);
    t.onerror = () => reject(t.error);
  });
}

export const listerChantiers = async () => {
  const tous = await tx('readonly', (s) => s.getAll());
  return tous.sort((a, b) => (b.modifie || 0) - (a.modifie || 0));
};
export const lireChantier = (id) => tx('readonly', (s) => s.get(id));
export const enregistrerChantier = (c) => tx('readwrite', (s) => s.put({ ...c, modifie: Date.now() }));
export const supprimerChantier = (id) => tx('readwrite', (s) => s.delete(id));

const CLE_REGLAGES = 'avantoit.reglages';
export function lireReglages(defaut) {
  try { return { ...defaut, ...JSON.parse(localStorage.getItem(CLE_REGLAGES) || '{}') }; }
  catch { return { ...defaut }; }
}
export function enregistrerReglages(r) {
  localStorage.setItem(CLE_REGLAGES, JSON.stringify(r));
}

const CLE_TUILES = 'avantoit.tuiles';
// réglages propres à chaque modèle de tuile (pureau, accessoires) modifiés par le couvreur
export function lireTuilesPerso() {
  try { return JSON.parse(localStorage.getItem(CLE_TUILES) || '{}'); } catch { return {}; }
}
export function enregistrerTuilesPerso(t) {
  localStorage.setItem(CLE_TUILES, JSON.stringify(t));
}

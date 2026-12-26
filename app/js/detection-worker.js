// Détection du toit (Web Worker) : modèle SlimSAM (licence Apache 2.0) exécuté
// sur le téléphone avec onnxruntime-web. Rien n'est envoyé sur internet.
import * as ort from '../vendor/ort/ort.wasm.min.mjs';

ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

const MODELE = new URL('../modele/slimsam/', import.meta.url).href;
const PROFONDEUR = new URL('../modele/profondeur/profondeur_parties.onnx', import.meta.url).href;
const PARTIES = new URL('../modele/profondeur/tete_parties.onnx', import.meta.url).href;
let encodeur = null, decodeur = null, tete = null;
let embeddings = null; // { cle, emb, pos }

async function charger() {
  if (!encodeur) encodeur = await ort.InferenceSession.create(MODELE + 'vision_encoder_quantized.onnx', { executionProviders: ['wasm'] });
  if (!decodeur) {
    decodeur = await ort.InferenceSession.create(MODELE + 'prompt_encoder_mask_decoder_quantized.onnx', { executionProviders: ['wasm'] });
  }
}

const MOY = [0.485, 0.456, 0.406], ECART = [0.229, 0.224, 0.225];

async function encoder({ cle, pixels, w, h }) {
  if (embeddings?.cle === cle) return;
  await charger();
  const N = 1024 * 1024;
  const x = new Float32Array(3 * N); // remplissage à 0 = rembourrage
  for (let y = 0; y < h; y++) {
    for (let i = 0; i < w; i++) {
      const o = (y * w + i) * 4, d = y * 1024 + i;
      for (let c = 0; c < 3; c++) x[c * N + d] = (pixels[o + c] / 255 - MOY[c]) / ECART[c];
    }
  }
  const r = await encodeur.run({ pixel_values: new ort.Tensor('float32', x, [1, 3, 1024, 1024]) });
  embeddings = { cle, emb: r.image_embeddings, pos: r.image_positional_embeddings };
}

async function decoder({ points }) {
  const n = points.length;
  const P = new Float32Array(n * 2), L = new BigInt64Array(n);
  points.forEach(([x, y, l], i) => { P[i * 2] = x; P[i * 2 + 1] = y; L[i] = BigInt(l); });
  const r = await decodeur.run({
    input_points: new ort.Tensor('float32', P, [1, 1, n, 2]),
    input_labels: new ort.Tensor('int64', L, [1, 1, n]),
    image_embeddings: embeddings.emb,
    image_positional_embeddings: embeddings.pos,
  });
  return { masques: r.pred_masks.data, scores: Array.from(r.iou_scores.data) };
}

// Carte « toit » : petite tête apprise, posée sur les mesures de l'encodeur (photo déjà analysée)
async function carteToit({ pixels, w, h }) {
  tete ||= await ort.InferenceSession.create(MODELE + 'tete_toit.onnx', { executionProviders: ['wasm'] });
  const n = 256 * 256, img = new Float32Array(3 * n), pos = new Float32Array(2 * 64 * 64);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) img[c * n + i] = pixels[i * 4 + c] / 255;
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    pos[y * 64 + x] = Math.min(1.5, (x + 0.5) * 16 / w);
    pos[4096 + y * 64 + x] = Math.min(1.5, (y + 0.5) * 16 / h);
  }
  const r = await tete.run({
    mesures: embeddings.emb,
    photo: new ort.Tensor('float32', img, [1, 3, 256, 256]),
    position: new ort.Tensor('float32', pos, [1, 2, 64, 64]),
  });
  return r.toit.data;
}

// Profondeur de la photo (Depth Anything V2 Small, licence Apache 2.0) : dit quels points du toit sont plus près ou plus
// loin, donc la pente et l'orientation de chaque versant. Le modèle est libéré aussitôt : la mémoire d'un téléphone
// est comptée.
async function profondeur({ pixels, w, h }) {
  if (encodeur) { await encodeur.release(); encodeur = null; }
  const s = await ort.InferenceSession.create(PROFONDEUR, { executionProviders: ['wasm'] });
  try {
    const n = w * h, x = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = (pixels[i * 4 + c] / 255 - MOY[c]) / ECART[c];
    const r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, h, w]) });
    return r[s.outputNames[0]].data;
  } finally { await s.release(); }
}

// Parties de la maison : les mesures internes du modèle de profondeur (3 couches) et la photo passent dans une petite tête
// apprise (outils/entrainement), qui rend pour chaque point la chance d'être tuile, cheminée, fenêtre de toit, mur, ciel,
// arbre ou gouttière. « garder » : une deuxième lecture suit, on ne recharge pas le modèle.
const JETONS = ['/depth_head/Reshape_1_output_0', '/depth_head/Reshape_2_output_0', '/depth_head/Reshape_3_output_0'];
let fond = null, teteParties = null;
async function parties({ pixels, w, h, garder }) {
  if (encodeur) { await encodeur.release(); encodeur = null; }
  try {
    fond ||= await ort.InferenceSession.create(PROFONDEUR, { executionProviders: ['wasm'] });
    teteParties ||= await ort.InferenceSession.create(PARTIES, { executionProviders: ['wasm'] });
    const n = w * h, x = new Float32Array(3 * n), y = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { const v = pixels[i * 4 + c] / 255; y[c * n + i] = v; x[c * n + i] = (v - MOY[c]) / ECART[c]; }
    const r = await fond.run({ pixel_values: new ort.Tensor('float32', x, [1, 3, h, w]) }, ['predicted_depth', ...JETONS]);
    const t = await teteParties.run({ t0: r[JETONS[0]], t1: r[JETONS[1]], t2: r[JETONS[2]], photo: new ort.Tensor('float32', y, [1, 3, h, w]) });
    return { d: r.predicted_depth.data, p: t.parties.data, ph: t.parties.dims[2], pw: t.parties.dims[3] };
  } finally { if (!garder && fond) { await fond.release(); fond = null; } }
}

self.onmessage = async (e) => {
  const { id, type } = e.data;
  try {
    if (type === 'encoder') {
      await encoder(e.data);
      self.postMessage({ id, ok: true });
    } else if (type === 'toit') {
      const carte = await carteToit(e.data);
      self.postMessage({ id, ok: true, carte });
    } else if (type === 'profondeur') {
      const d = await profondeur(e.data);
      self.postMessage({ id, ok: true, d }, [d.buffer]);
    } else if (type === 'parties') {
      const r = await parties(e.data);
      self.postMessage({ id, ok: true, ...r }, [r.d.buffer, r.p.buffer]);
    } else if (type === 'decoder') {
      const r = await decoder(e.data);
      self.postMessage({ id, ok: true, ...r }, [r.masques.buffer]);
    }
  } catch (err) {
    self.postMessage({ id, ok: false, erreur: String(err?.message || err) });
  }
};

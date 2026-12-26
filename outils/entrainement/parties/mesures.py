"""Passe les photos étiquetées dans le modèle de profondeur de l'appli et garde ses mesures internes.

    python mesures.py sortie dossier…

Chaque photo sert quatre fois : entière, recadrée sur le toit avec 20 % de marge (comme dans l'appli), et deux gros plans au
hasard, avec un peu de changement de lumière et parfois retournée.
"""
import glob
import os
import random
import sys

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageEnhance
from scipy import ndimage as nd

ICI = os.path.dirname(os.path.abspath(__file__))
MODELE = os.path.join(ICI, '../../../app/modele/profondeur/profondeur_parties.onnx')
COUCHES = ['/depth_head/Reshape_1_output_0', '/depth_head/Reshape_2_output_0', '/depth_head/Reshape_3_output_0']
MOYENNE = np.array([.485, .456, .406], np.float32)
ECART = np.array([.229, .224, .225], np.float32)
TOIT, GOUTTIERE = 1, 7


def taille(w0, h0):
    """518 px au plus grand côté, en multiples de 14 : comme js/detection.js."""
    k = 518 / max(w0, h0)
    return max(14, round(w0 * k / 14) * 14), max(14, round(h0 * k / 14) * 14)


def cadres(lab, hasard):
    H, W = lab.shape
    ys, xs = np.nonzero(lab == TOIT)
    out = [(0, 0, W, H)]
    if len(ys) <= .004 * W * H:
        return out
    x0, x1 = np.quantile(xs, [.005, .995])
    y0, y1 = np.quantile(ys, [.005, .995])
    m = .2 * max(x1 - x0, y1 - y0)
    out.append((max(0, x0 - m), max(0, y0 - m), min(W, x1 + m), min(H, y1 + m)))
    for _ in range(2):
        k, forme, j = hasard.uniform(.3, .8), hasard.uniform(.7, 1.6), hasard.randrange(len(ys))
        w, h = min(W, k * max(W, H) * forme ** .5), min(H, k * max(W, H) / forme ** .5)
        x0 = min(max(0, xs[j] + hasard.uniform(-.25, .25) * w - w / 2), W - w)
        y0 = min(max(0, ys[j] + hasard.uniform(-.25, .25) * h - h / 2), H - h)
        out.append((x0, y0, x0 + w, y0 + h))
    return out


def corriger(lab):
    """Une « gouttière » épaisse est en fait un toit vu de très bas."""
    lab = lab.copy()
    z, n = nd.label(lab == GOUTTIERE)
    for q in range(1, n + 1):
        ys, xs = np.nonzero(z == q)
        if len(xs) >= 30 and np.sqrt(max(12 * np.linalg.eigvalsh(np.cov(np.stack([xs, ys]).astype(float)))[0], 1)) > .022 * max(lab.shape):
            lab[z == q] = TOIT
    return lab


def main():
    sortie, dossiers = sys.argv[1], sys.argv[2:]
    os.makedirs(sortie, exist_ok=True)
    modele = ort.InferenceSession(MODELE)
    for f in [f for d in dossiers for f in sorted(glob.glob(d + '/*_q.png'))]:
        nom = os.path.basename(f)[:-6]
        hasard = random.Random(nom)
        photo = Image.open(f[:-6] + '.jpg').convert('RGB')
        lab = corriger(np.asarray(Image.open(f)))
        parties = Image.fromarray(lab)
        for c, cadre in enumerate(cadres(lab, hasard)):
            cadre = tuple(round(v) for v in cadre)
            cote = taille(cadre[2] - cadre[0], cadre[3] - cadre[1])
            i, l = photo.crop(cadre).resize(cote, Image.BICUBIC), parties.crop(cadre).resize(cote, Image.NEAREST)
            if c and hasard.random() < .5:
                i, l = i.transpose(Image.FLIP_LEFT_RIGHT), l.transpose(Image.FLIP_LEFT_RIGHT)
            if c:
                i = ImageEnhance.Brightness(i).enhance(hasard.uniform(.65, 1.3))
                i = ImageEnhance.Color(i).enhance(hasard.uniform(.6, 1.4))
                i = ImageEnhance.Contrast(i).enhance(hasard.uniform(.75, 1.25))
            x = ((np.asarray(i, np.float32) / 255 - MOYENNE) / ECART).transpose(2, 0, 1)[None]
            e = np.concatenate(modele.run(COUCHES, {'pixel_values': x}))
            echelle = np.abs(e).max(axis=(2, 3), keepdims=True) / 127 + 1e-6
            np.savez(f'{sortie}/{nom}_{c}.npz', e=np.round(e / echelle).astype(np.int8), sc=echelle.astype(np.float32), i=np.asarray(i), l=np.asarray(l))


if __name__ == '__main__':
    main()

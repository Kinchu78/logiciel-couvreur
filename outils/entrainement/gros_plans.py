"""Recadre les photos étiquetées sur leur toit, pour apprendre aussi les photos prises de près.

    python gros_plans.py photos.parquet dossier [essai.txt]

essai.txt : fichiers .npz gardés pour noter (entrainer.py), jamais recadrés. Écrit <id>_z.npz, <id>_z.jpg et
<id>_z_t.npy (étiquette déjà recalée). À lancer après encoder.py et etiqueter.py.
"""
import glob
import io
import os
import random
import re
import sys

import numpy as np
import onnxruntime
import pyarrow.parquet as pq
from PIL import Image

from encoder import MODELE, preparer
from entrainer import etiquette


def fenetre(toit, hasard):
    """Cadre au hasard (28 à 70 % de la photo) où le toit occupe la part voulue."""
    H, W = toit.shape
    ys, xs = np.nonzero(toit)
    voulu, mieux = hasard.uniform(.35, .9), None
    for _ in range(300):
        k = hasard.uniform(.28, .7)
        w, h = W * k, H * k * hasard.uniform(.8, 1.2)
        j = hasard.randrange(len(ys))
        x0 = min(max(0, xs[j] - w * hasard.random()), W - w)
        y0 = min(max(0, ys[j] - h * hasard.random()), max(0, H - h))
        h = min(h, H - y0)
        part = toit[int(y0):int(y0 + h), int(x0):int(x0 + w)].mean()
        ecart = abs(part - voulu) - .25 * k
        if mieux is None or ecart < mieux[0]:
            mieux = ecart, x0 / W, y0 / H, w / W, h / H
    return mieux[1:]


def main():
    source, dossier = sys.argv[1:3]
    essai = set(open(sys.argv[3]).read().split()) if len(sys.argv) > 3 else set()
    images = pq.read_table(source, columns=['image'])['image']
    encodeur = onnxruntime.InferenceSession(MODELE)
    hasard = random.Random(7)
    for f in sorted(glob.glob(dossier + '/*.npz')):
        numero, sortie = re.fullmatch(r'(\d+)\.npz', os.path.basename(f)), f[:-4] + '_z'
        if not numero or f in essai or os.path.exists(sortie + '.npz') or not os.path.exists(f[:-4] + '_t.npy'):
            continue
        y = etiquette(f[:-4] + '_t.npy')
        H, W = y.shape
        if (y > 127).mean() < .02:
            continue
        x0, y0, w, h = fenetre(y > 127, hasard)
        v = images[int(numero.group(1))].as_py()
        photo = Image.open(io.BytesIO(v['bytes'] if isinstance(v, dict) else v)).convert('RGB')
        c = photo.crop([round(x0 * photo.width), round(y0 * photo.height), round((x0 + w) * photo.width), round((y0 + h) * photo.height)])
        if min(c.size) < 100:
            continue
        q = 1024 / max(c.size)
        c = c.resize((round(c.width * q), round(c.height * q)), Image.BICUBIC)
        cadre = [round(x0 * W), round(y0 * H), max(round(x0 * W) + 2, round((x0 + w) * W)), max(round(y0 * H) + 2, round((y0 + h) * H))]
        np.save(sortie + '_t.npy', np.asarray(Image.fromarray(y).crop(cadre).resize((c.width // 4, c.height // 4), Image.BICUBIC)))
        x, l, k = preparer(c)
        c.save(sortie + '.jpg', quality=88)
        np.savez(sortie + '.npz', e=encodeur.run(['image_embeddings'], {'pixel_values': x})[0][0].astype(np.float16), wh=[l, k])


if __name__ == '__main__':
    main()

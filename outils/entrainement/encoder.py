"""Passe des photos de maisons dans l'encodeur de l'appli (SlimSAM), pour apprendre la carte « toit ».

    python encoder.py photos.parquet dossier_sortie [nombre] [ids_exclus.txt]

photos.parquet : une colonne « image » (octets), et si possible « Type » et « Facades » (nombre de façades).
Écrit pour chaque photo : <id>.npz (mesures de l'encodeur, taille) et <id>.jpg (1024 px au plus).
ids_exclus.txt : numéros des photos gardées pour les essais, à ne jamais apprendre.
"""
import io
import os
import random
import sys
import time

import numpy as np
import onnxruntime
import pyarrow.parquet as pq
from PIL import Image

ICI = os.path.dirname(os.path.abspath(__file__))
MODELE = os.path.join(ICI, '../../app/modele/slimsam/vision_encoder_quantized.onnx')
MOYENNE = np.array([.485, .456, .406], np.float32)
ECART = np.array([.229, .224, .225], np.float32)


def preparer(im):
    """Même préparation que js/detection-worker.js : 1024 px, complété par du vide."""
    k = 1024 / max(im.size)
    w, h = round(im.width * k), round(im.height * k)
    x = np.zeros((1, 3, 1024, 1024), np.float32)
    pixels = np.asarray(im.resize((w, h), Image.BICUBIC), np.float32) / 255
    x[0, :, :h, :w] = ((pixels - MOYENNE) / ECART).transpose(2, 0, 1)
    return x, w, h


def main():
    source, sortie = sys.argv[1:3]
    nombre = int(sys.argv[3]) if len(sys.argv) > 3 else 700
    exclus = {int(v) for v in open(sys.argv[4]).read().split()} if len(sys.argv) > 4 else set()
    os.makedirs(sortie, exist_ok=True)
    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = int(os.environ.get('NT', '4'))
    encodeur = onnxruntime.InferenceSession(MODELE, options)

    table = pq.read_table(source)
    images = table['image']
    ids = [i for i in range(len(images)) if i not in exclus]
    random.Random(11).shuffle(ids)
    if {'Type', 'Facades'} <= set(table.column_names):
        # maisons à 3 ou 4 façades : celles dont on voit vraiment le toit
        t = table.select(['Type', 'Facades']).to_pydict()
        ids = [i for i in ids if str(t['Facades'][i])[:1] in ('3', '4') and 'appart' not in str(t['Type'][i]).lower()]

    debut = time.time()
    for n, i in enumerate(ids[:nombre]):
        fichier = os.path.join(sortie, f'{i:05d}.npz')
        if os.path.exists(fichier):
            continue
        v = images[i].as_py()
        try:
            photo = Image.open(io.BytesIO(v['bytes'] if isinstance(v, dict) else v)).convert('RGB')
        except OSError:
            continue
        if min(photo.size) < 400:
            continue
        x, w, h = preparer(photo)
        mesures = encodeur.run(['image_embeddings'], {'pixel_values': x})[0][0]
        photo.thumbnail((1024, 1024))
        photo.save(fichier[:-3] + 'jpg', quality=88)
        np.savez(fichier, e=mesures.astype(np.float16), wh=[w, h])
        if n % 50 == 0:
            print(n, round(time.time() - debut), 's', flush=True)


if __name__ == '__main__':
    main()

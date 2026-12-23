"""Étiquette les photos : un grand modèle (Mask2Former, classe « roof » de COCO) dessine le toit à la place d'un humain.

    python etiqueter.py dossier [modele]

Écrit <id>_t.npy à côté de chaque <id>.jpg : la note « toit » (0 à 255), au quart de la taille.
Ce grand modèle sert seulement ici : il ne va jamais dans l'appli.
"""
import glob
import os
import sys
import time

import numpy as np
import torch
from PIL import Image, ImageOps
from transformers import Mask2FormerForUniversalSegmentation

COTE = 768
MOYENNE = torch.tensor([.485, .456, .406])[:, None, None]
ECART = torch.tensor([.229, .224, .225])[:, None, None]


def note_toit(modele, im):
    k = COTE / max(im.size)
    w, h = [max(64, round(v * k / 32) * 32) for v in im.size]
    x = torch.from_numpy(np.asarray(im.resize((w, h), Image.BICUBIC)).copy()).permute(2, 0, 1) / 255
    with torch.no_grad():
        o = modele(pixel_values=((x - MOYENNE) / ECART)[None])
    classes = o.class_queries_logits[0].softmax(-1)[:, :-1]
    masques = o.masks_queries_logits[0].sigmoid()
    notes = torch.einsum('qc,qhw->chw', classes, masques)
    toit = next(k for k, v in modele.config.id2label.items() if v == 'roof')
    return (notes[toit] / notes.sum(0).clamp(min=.3)).numpy()


def main():
    dossier = sys.argv[1]
    nom = sys.argv[2] if len(sys.argv) > 2 else 'facebook/mask2former-swin-base-coco-panoptic'
    torch.set_num_threads(int(os.environ.get('NT', '4')))
    modele = Mask2FormerForUniversalSegmentation.from_pretrained(nom).eval()
    debut = time.time()
    photos = [f for f in sorted(glob.glob(dossier + '/*.jpg')) if not os.path.exists(f[:-4] + '_t.npy')]
    for n, f in enumerate(photos):
        im = ImageOps.exif_transpose(Image.open(f)).convert('RGB')
        np.save(f[:-4] + '_t.npy', (np.clip(note_toit(modele, im), 0, 1) * 255).astype(np.uint8))
        if n % 20 == 0:
            print(n, 'sur', len(photos), round(time.time() - debut), 's', flush=True)


if __name__ == '__main__':
    main()

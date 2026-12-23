"""Apprend la tête « toit » sur les photos encodées (encoder.py) et étiquetées (etiqueter.py).

    python entrainer.py dossier tete.pt [tours] [tete_de_depart.pt]

Une photo sur dix (30 au moins) est mise de côté pour noter le résultat (part commune entre toit trouvé et toit réel) :
la liste est gardée dans dossier/essai.txt, et les gros plans tirés de ces photos ne sont pas appris non plus.
"""
import glob
import os
import random
import sys
import time

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image

from tete import Tete

LOT = 8


def etiquette(fichier):
    """Note du grand modèle -> part de toit. « toit » y est en concurrence avec « maison » : son échelle varie
    d'une photo à l'autre, on la recale sur les endroits les plus sûrs."""
    if fichier.endswith('_z_t.npy'):
        return np.load(fichier)  # gros plan (gros_plans.py) : déjà recalée
    a = np.load(fichier).astype(np.float32) / 255
    e = float(np.clip(np.quantile(a, .995), .16, .42))
    return (np.clip((a / e - .22) / .4, 0, 1) * 255).astype(np.uint8)


def charger(f):
    z = np.load(f)
    w, h = z['wh']
    W, H = max(1, round(w / 4)), max(1, round(h / 4))
    photo = np.zeros((256, 256, 3), np.uint8)
    photo[:H, :W] = np.asarray(Image.open(f[:-3] + 'jpg').convert('RGB').resize((W, H), Image.BICUBIC))
    toit = np.zeros((256, 256), np.uint8)
    toit[:H, :W] = np.asarray(Image.fromarray(etiquette(f[:-4] + '_t.npy')).resize((W, H), Image.BILINEAR))
    vrai = np.zeros((256, 256), bool)
    vrai[:H, :W] = True
    return torch.from_numpy(z['e']), torch.from_numpy(photo).permute(2, 0, 1), torch.from_numpy(toit), torch.from_numpy(vrai), (w, h)


def position(taille):
    w, h = taille
    x = (torch.arange(64) + .5) * 16 / w
    y = (torch.arange(64) + .5) * 16 / h
    return torch.stack([x[None].expand(64, 64), y[:, None].expand(64, 64)]).clamp(0, 1.5).float()


def lot(photos, varier):
    e = torch.stack([p[0].float() for p in photos])
    i = torch.stack([p[1] for p in photos]).float() / 255
    y = torch.stack([p[2] for p in photos]).float()[:, None] / 255
    v = torch.stack([p[3] for p in photos])[:, None].float()
    pos = torch.stack([position(p[4]) for p in photos])
    if varier:
        i = (i * random.uniform(.8, 1.2) + random.uniform(-.08, .08)).clamp(0, 1)
    return e, i, pos, y, v


def noter(m, photos):
    m.eval()
    commun = total = 0
    notes = []
    with torch.no_grad():
        for k in range(0, len(photos), LOT):
            e, i, p, y, v = lot(photos[k:k + LOT], False)
            q, t = (m(e, i, p).sigmoid() > .5).float() * v, (y > .5).float() * v
            a, u = (q * t).sum((1, 2, 3)), ((q + t) > 0).float().sum((1, 2, 3))
            commun += a.sum().item()
            total += u.sum().item()
            notes += [(x / z).item() for x, z in zip(a, u) if z > 300]
    return commun / total, float(np.median(notes))


def main():
    dossier, sortie = sys.argv[1:3]
    tours = int(sys.argv[3]) if len(sys.argv) > 3 else 24
    torch.set_num_threads(int(os.environ.get('NT', '4')))
    torch.manual_seed(1)
    random.seed(1)
    fichiers = sorted(f for f in glob.glob(dossier + '/*.npz') if os.path.exists(f[:-4] + '_t.npy'))
    liste = dossier + '/essai.txt'
    if not os.path.exists(liste):
        entieres = [f for f in fichiers if not f.endswith('_z.npz')]
        random.Random(3).shuffle(entieres)
        with open(liste, 'w') as s:
            s.write('\n'.join(entieres[:max(30, len(entieres) // 10)]))
    gardees = set(open(liste).read().split())
    essai = [charger(f) for f in fichiers if f in gardees]
    appris = [charger(f) for f in fichiers if f.replace('_z.npz', '.npz') not in gardees]
    print(len(appris), 'photos apprises,', len(essai), 'gardées pour noter')

    m = Tete()
    if len(sys.argv) > 4:
        m.load_state_dict(torch.load(sys.argv[4]))
    opt = torch.optim.AdamW(m.parameters(), lr=3e-3, weight_decay=2e-3)
    pas = tours * (len(appris) // LOT)
    rythme = torch.optim.lr_scheduler.OneCycleLR(opt, 3e-3, total_steps=pas + 1, pct_start=.15)
    debut, mieux = time.time(), 0
    for tour in range(tours):
        m.train()
        random.shuffle(appris)
        somme = 0
        for k in range(0, len(appris) - LOT + 1, LOT):
            e, i, p, y, v = lot(appris[k:k + LOT], True)
            o = m(e, i, p)
            bce = (F.binary_cross_entropy_with_logits(o, y, reduction='none') * v).sum() / v.sum()
            q = o.sigmoid() * v
            forme = 1 - (2 * (q * y).sum((1, 2, 3)) + 50) / ((q + y * v).sum((1, 2, 3)) + 50)
            perte = bce + .4 * forme.mean()
            opt.zero_grad()
            perte.backward()
            torch.nn.utils.clip_grad_norm_(m.parameters(), 2)
            opt.step()
            rythme.step()
            somme += perte.item()
        if tour % 3 == 2 or tour == tours - 1:
            total, mediane = noter(m, essai)
            print(f'tour {tour + 1} : perte {somme / (len(appris) // LOT):.3f}, part commune {total:.3f}, '
                  f'photo médiane {mediane:.3f}, {time.time() - debut:.0f} s', flush=True)
            if total > mieux:
                mieux = total
                torch.save(m.state_dict(), sortie)


if __name__ == '__main__':
    main()

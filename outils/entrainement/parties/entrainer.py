"""Apprend la tête « parties » sur les photos étiquetées (etiqueter.py) et passées dans le modèle (mesures.py).

    python entrainer.py mesures tete.pt [tours] [tete_de_depart.pt]

Une photo sur douze (8 au moins) est mise de côté : après chaque tour, la note de chaque partie sur ces photos jamais
apprises est affichée (surface commune / surface totale, 1 = parfait).
"""
import glob
import os
import random
import sys

import numpy as np
import torch
import torch.nn.functional as F

from tete import PARTIES, Parties

N, TOIT, LOT = len(PARTIES), 1, 3
# petites parties : une erreur y coûte plus cher
POIDS = torch.tensor([.7, 1.2, 3., 3., 1., .8, .8, 2.2])
FINES = (1, 2, 3, 7)  # toit, cheminée, posé sur le toit, gouttière


def dans_le_toit(lab, portee=41):
    """Mur, cheminée, fenêtre ou gouttière pris dans le toit (lucarnes, souches) : du toit tout près, des deux côtés ou
    au-dessus et d'un côté. C'est le plus difficile, surtout un pignon en brique de la couleur des tuiles."""
    def avant(t):  # du toit parmi les « portee » points qui précèdent, sur la ligne
        s = np.pad(np.cumsum(t, 1), ((0, 0), (portee + 1, 0)))[:, :t.shape[1] + portee]
        return s[:, portee:] > s[:, :-portee]
    toit = lab == TOIT
    gauche, droite, haut = avant(toit), avant(toit[:, ::-1])[:, ::-1], avant(toit.T).T
    return np.isin(lab, (2, 3, 4, 7)) & ((gauche & droite) | (haut & (gauche | droite)))


def preparer(photo, apprendre):
    e, echelle, image, lab, dedans = photo
    e = torch.from_numpy(e.astype(np.float32) * echelle)
    image = torch.from_numpy(image.copy()).permute(2, 0, 1).float() / 255
    lab = torch.from_numpy(lab.copy()).long()
    if apprendre:
        # une fenêtre au hasard, souvent sur le toit ou une lucarne : les mesures viennent déjà de toute la photo
        h, w = e.shape[-2:]
        a, b = min(h, random.randint(16, 24)), min(w, random.randint(16, 24))
        ys, xs = dedans if len(dedans[0]) > 60 and random.random() < .45 else torch.nonzero(lab == TOIT, as_tuple=True)
        if len(ys) and random.random() < .8:
            q = random.randrange(len(ys))
            y, x = int(ys[q]) // 14 - random.randrange(a), int(xs[q]) // 14 - random.randrange(b)
        else:
            y, x = random.randint(0, h - a), random.randint(0, w - b)
        y, x = min(max(0, y), h - a), min(max(0, x), w - b)
        e = e[..., y:y + a, x:x + b]
        image = image[:, y * 14:(y + a) * 14, x * 14:(x + b) * 14]
        lab = lab[y * 14:(y + a) * 14, x * 14:(x + b) * 14]
        image = (image * random.uniform(.85, 1.15) + random.uniform(-.06, .06) + torch.randn(3, 1, 1) * .02).clamp(0, 1)
    return e[0][None], e[1][None], e[2][None], image[None], lab[None]


def perte(notes, lab):
    h = F.interpolate(notes, size=lab.shape[-2:], mode='bilinear', align_corners=False)
    erreur = F.cross_entropy(h, lab, weight=POIDS, reduction='none')
    # les bords du toit et ce qui est pris dedans comptent plus : c'est là que les défauts se voient
    toit = (lab == TOIT).float()[:, None]
    bord = 1 + 1.5 * (F.max_pool2d(toit, 9, 1, 4) + F.max_pool2d(-toit, 9, 1, 4))[:, 0]
    bord = bord + 2.5 * torch.from_numpy(np.stack([dans_le_toit(v) for v in lab.numpy()])).float()
    total = (erreur * bord).sum() / bord.sum()
    p, ecarts = h.softmax(1), []
    for c in FINES:
        vrai = (lab == c).float()
        if vrai.sum() > 40:
            ecarts.append(1 - (2 * (p[:, c] * vrai).sum() + 20) / ((p[:, c] + vrai).sum() + 20))
    return total + .35 * sum(ecarts) / max(1, len(ecarts))


@torch.no_grad()
def noter(modele, photos):
    modele.eval()
    commun, tout = np.zeros(N), np.zeros(N)
    for photo in photos:
        *x, lab = preparer(photo, False)
        trouve = F.interpolate(modele(*x), size=lab.shape[-2:], mode='bilinear', align_corners=False).argmax(1)
        for c in range(N):
            commun[c] += ((trouve == c) & (lab == c)).sum().item()
            tout[c] += ((trouve == c) | (lab == c)).sum().item()
    modele.train()
    return ', '.join(f'{nom} {v:.2f}' for nom, v in zip(PARTIES, commun / np.maximum(tout, 1)))


def main():
    dossier, sortie = sys.argv[1:3]
    tours = int(sys.argv[3]) if len(sys.argv) > 3 else 12
    torch.manual_seed(1)
    random.seed(1)
    fichiers = sorted(glob.glob(dossier + '/*.npz'))
    numero = lambda f: os.path.basename(f).rsplit('_', 1)[0]
    ids = sorted({numero(f) for f in fichiers})
    random.Random(3).shuffle(ids)
    cote = set(ids[:max(8, len(ids) // 12)])

    def lire(f):
        z = np.load(f)
        return [*(z[k] for k in ('e', 'sc', 'i', 'l')), np.nonzero(dans_le_toit(z['l']))]
    appris = [lire(f) for f in fichiers if numero(f) not in cote]
    essai = [lire(f) for f in fichiers if numero(f) in cote]
    modele = Parties().to(memory_format=torch.channels_last)
    if len(sys.argv) > 4:
        modele.load_state_dict(torch.load(sys.argv[4]))
    pas = float(os.environ.get('PAS', '2.5e-3'))
    opt = torch.optim.AdamW(modele.parameters(), lr=pas, weight_decay=.01)
    rythme = torch.optim.lr_scheduler.OneCycleLR(opt, pas, total_steps=tours * len(appris) // LOT + 2, pct_start=.12)
    for tour in range(tours):
        random.shuffle(appris)
        for j, photo in enumerate(appris):
            *x, lab = preparer(photo, True)
            (perte(modele(*x), lab) / LOT).backward()
            if j % LOT == LOT - 1:
                torch.nn.utils.clip_grad_norm_(modele.parameters(), 2)
                opt.step()
                opt.zero_grad()
                rythme.step()
        print(tour, noter(modele, essai), flush=True)
        torch.save(modele.state_dict(), sortie)


if __name__ == '__main__':
    main()

"""Tête « parties » : ce que l'appli ajoute au modèle de profondeur pour reconnaître les parties d'une maison.

Entrées : les mesures internes de trois couches du modèle de profondeur (384 nombres pour chaque carré de 14 pixels) et la
photo elle-même, pour des bords nets. Sortie : huit notes pour un pixel sur deux (voir PARTIES).
"""
import torch
import torch.nn as nn
import torch.nn.functional as F

PARTIES = ['reste', 'toit', 'cheminée', 'posé sur le toit', 'mur', 'ciel', 'arbre', 'gouttière']


def couche(a, b, k=3, d=1):
    return nn.Sequential(nn.Conv2d(a, a, k, padding=d * (k // 2), dilation=d, groups=a, bias=False), nn.Conv2d(a, b, 1), nn.GroupNorm(4, b), nn.ReLU())


def descente(a, b, *suite):
    return nn.Sequential(nn.Conv2d(a, b, 3, stride=2, padding=1), nn.GroupNorm(4, b), nn.ReLU(), *suite)


def agrandir(v, modele):
    return F.interpolate(v, size=modele.shape[-2:], mode='bilinear', align_corners=False)


class Parties(nn.Module):
    def __init__(s, c=96, n=len(PARTIES)):
        super().__init__()
        # mesures du modèle de profondeur
        s.t = nn.ModuleList([nn.Conv2d(384, c, 1) for _ in range(3)])
        s.gn, s.g1, s.g2, s.drop = nn.GroupNorm(4, c), couche(c, c, 5), couche(c, c, 5, 2), nn.Dropout2d(.1)
        # photo : à la moitié, au quart et au huitième de sa taille
        s.a = nn.Sequential(nn.Conv2d(3, 16, 3, stride=2, padding=1), nn.ReLU(), couche(16, 24))
        s.b = descente(24, 40, couche(40, 48), couche(48, 48))
        s.d = descente(48, 64, couche(64, 64), couche(64, 64, 3, 2))
        # réunion, du plus grossier au plus fin
        s.m8 = nn.Sequential(couche(c + 64, 96, 5), couche(96, 96, 5, 2), couche(96, 64))
        s.m4 = nn.Sequential(couche(64 + 48, 64), couche(64, 48))
        s.m2 = nn.Sequential(couche(48 + 24, 32), couche(32, 24))
        s.o = nn.Conv2d(24, n, 1)

    def forward(s, t0, t1, t2, photo):
        x = F.relu(s.gn(sum(l(s.drop(e)) for l, e in zip(s.t, (t0, t1, t2)))))
        x = x + s.g1(x)
        x = x + s.g2(x)
        a = s.a(photo * 2 - 1)
        b = s.b(a)
        d = s.d(b)
        y = s.m8(torch.cat([agrandir(x, d), d], 1))
        y = s.m4(torch.cat([agrandir(y, b), b], 1))
        y = s.m2(torch.cat([agrandir(y, a), a], 1))
        return s.o(y)

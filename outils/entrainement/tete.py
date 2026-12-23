"""Petite tête « toit », posée sur les mesures de SlimSAM (que l'appli calcule déjà) et sur la photo en 256 × 256."""
import torch
import torch.nn as nn
import torch.nn.functional as F


class Tete(nn.Module):
    def __init__(self, c=48):
        super().__init__()
        self.e = nn.Conv2d(256 + 2, c, 1)
        self.d1 = nn.Conv2d(c, c, 5, padding=2, groups=c)
        self.p1 = nn.Conv2d(c, c, 1)
        self.d2 = nn.Conv2d(c, c, 5, padding=4, dilation=2, groups=c)
        self.p2 = nn.Conv2d(c, c, 1)
        self.i1 = nn.Conv2d(3, 12, 3, padding=1)
        self.i2 = nn.Conv2d(12, 20, 3, stride=2, padding=1)
        self.i3 = nn.Conv2d(20, 20, 3, padding=1)
        self.m = nn.Conv2d(c + 20, 32, 3, padding=1)
        self.m2 = nn.Conv2d(32, 20, 3, padding=1)
        self.f = nn.Conv2d(20 + 12, 16, 3, padding=1)
        self.o = nn.Conv2d(16, 1, 1)
        self.drop = nn.Dropout2d(.1)

    def forward(self, mesures, photo, position):
        """mesures 256×64×64, photo 3×256×256 (0 à 1, vide à 0), position 2×64×64 (x et y dans la photo)."""
        x = F.relu(self.e(torch.cat([self.drop(mesures * 4), position], 1)))
        x = x + F.relu(self.p1(self.d1(x)))
        x = x + F.relu(self.p2(self.d2(x)))
        a = F.relu(self.i1(photo * 2 - 1))
        b = F.relu(self.i3(F.relu(self.i2(a))))
        x = F.interpolate(x, scale_factor=2, mode='bilinear', align_corners=False)
        x = F.relu(self.m2(F.relu(self.m(torch.cat([x, b], 1)))))
        x = F.interpolate(x, scale_factor=2, mode='bilinear', align_corners=False)
        return self.o(F.relu(self.f(torch.cat([x, a], 1))))

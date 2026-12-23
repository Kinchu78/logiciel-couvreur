"""Met la tête apprise au format de l'appli : python exporter.py tete.pt  ->  app/modele/slimsam/tete_toit.onnx"""
import os
import sys

import numpy as np
import onnxruntime
import torch

from tete import Tete

SORTIE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../app/modele/slimsam/tete_toit.onnx')


class Chance(torch.nn.Module):
    def __init__(self, tete):
        super().__init__()
        self.tete = tete

    def forward(self, mesures, photo, position):
        return self.tete(mesures, photo, position).sigmoid()


def main():
    tete = Tete()
    tete.load_state_dict(torch.load(sys.argv[1]))
    m = Chance(tete).eval()
    exemple = torch.randn(1, 256, 64, 64) * .15, torch.rand(1, 3, 256, 256), torch.rand(1, 2, 64, 64)
    torch.onnx.export(m, exemple, SORTIE, input_names=['mesures', 'photo', 'position'], output_names=['toit'],
                      opset_version=17, dynamo=False)
    entrees = {n: t.numpy() for n, t in zip(['mesures', 'photo', 'position'], exemple)}
    r = onnxruntime.InferenceSession(SORTIE).run(None, entrees)[0]
    with torch.no_grad():
        ecart = np.abs(r - m(*exemple).numpy()).max()
    print(f'{os.path.getsize(SORTIE) // 1024} Ko, écart avec le modèle appris : {ecart:.6f}')


if __name__ == '__main__':
    main()

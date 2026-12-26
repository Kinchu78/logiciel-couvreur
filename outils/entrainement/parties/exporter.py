"""Écrit la tête apprise pour l'appli, et prépare le modèle de profondeur (trois sorties de plus, mêmes poids).

    python exporter.py tete.pt [depth-anything-v2-small_quantized.onnx]
"""
import os
import sys

import onnx
import torch

from tete import Parties

DOSSIER = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../app/modele/profondeur/')
COUCHES = ['/depth_head/Reshape_1_output_0', '/depth_head/Reshape_2_output_0', '/depth_head/Reshape_3_output_0']


class Chances(torch.nn.Module):
    """Notes → chances entre 0 et 1, dont la somme fait 1."""

    def __init__(s, tete):
        super().__init__()
        s.tete = tete

    def forward(s, t0, t1, t2, photo):
        return s.tete(t0, t1, t2, photo).softmax(1)


tete = Parties()
tete.load_state_dict(torch.load(sys.argv[1]))
exemple = (*[torch.randn(1, 384, 37, 28)] * 3, torch.rand(1, 3, 518, 392))
libres = {**{f't{k}': {2: 'a', 3: 'b'} for k in range(3)}, 'photo': {2: 'h', 3: 'w'}, 'parties': {2: 'y', 3: 'x'}}
torch.onnx.export(Chances(tete).eval(), exemple, DOSSIER + 'tete_parties.onnx', input_names=['t0', 't1', 't2', 'photo'],
                  output_names=['parties'], dynamic_axes=libres, opset_version=17, dynamo=False)
if len(sys.argv) > 2:
    m = onnx.load(sys.argv[2])
    for nom in COUCHES:
        m.graph.output.append(onnx.helper.make_tensor_value_info(nom, onnx.TensorProto.FLOAT, None))
    onnx.save(m, DOSSIER + 'profondeur_parties.onnx')

"""Étiquette des photos de maisons : pour chaque pixel, la partie de la maison (voir PARTIES dans tete.py).

    python etiqueter.py dossier [k n]     # lit *.jpg (768 px environ), écrit <photo>_q.png ; k, n : une photo sur n

Trois grands modèles se partagent le travail, aucun n'est dans l'appli :
- Mask2Former dit en gros où sont le toit, les murs, le ciel et les arbres ;
- Grounding DINO trouve cheminées, fenêtres, panneaux solaires, antennes et gouttières ;
- SAM 2.1 redessine chaque contour au plus près.
"""
import glob
import os
import sys

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image
from scipy import ndimage as nd
from transformers import AutoProcessor, GroundingDinoForObjectDetection, Mask2FormerForUniversalSegmentation, Sam2Model, Sam2Processor

RESTE, TOIT, CHEMINEE, POSE, MUR, CIEL, VERT, GOUTTIERE = range(8)
MOYENNE = torch.tensor([.485, .456, .406])[:, None, None]
ECART = torch.tensor([.229, .224, .225])[:, None, None]
A_CHERCHER = 'chimney. window. solar panel. satellite dish. rain gutter. roof edge trim.'

zones = Mask2FormerForUniversalSegmentation.from_pretrained('facebook/mask2former-swin-base-coco-panoptic').eval()
lire_objets = AutoProcessor.from_pretrained('IDEA-Research/grounding-dino-base')
objets = GroundingDinoForObjectDetection.from_pretrained('IDEA-Research/grounding-dino-base').eval()
lire_contours = Sam2Processor.from_pretrained('facebook/sam2.1-hiera-small')
contours = Sam2Model.from_pretrained('facebook/sam2.1-hiera-small').eval()


def partie(nom):
    """Classe de Mask2Former → partie de la maison."""
    if nom == 'roof':
        return TOIT
    if nom.startswith(('wall', 'window')) or nom in ('door-stuff', 'house', 'building-other-merged', 'building', 'curtain'):
        return MUR
    if nom.startswith('sky'):
        return CIEL
    if nom.startswith(('tree', 'grass')) or nom in ('flower', 'potted plant'):
        return VERT
    return RESTE


GROUPE = torch.tensor([partie(zones.config.id2label[k]) for k in range(len(zones.config.id2label))])


def notes(im, cote=768):
    k = cote / max(im.size)
    w, h = [max(64, round(v * k / 32) * 32) for v in im.size]
    x = torch.from_numpy(np.asarray(im.resize((w, h), Image.BICUBIC)).copy()).permute(2, 0, 1) / 255
    o = zones(pixel_values=((x - MOYENNE) / ECART)[None])
    classes = o.class_queries_logits[0].float().softmax(-1)[:, :-1]
    masques = o.masks_queries_logits[0].float().sigmoid()
    n = torch.einsum('qc,qhw->chw', classes, masques).float()
    z = torch.zeros(7, *n.shape[1:]).index_add_(0, GROUPE, n)
    return F.interpolate(z[None], size=im.size[::-1], mode='bilinear')[0].numpy()


def elargir(m, r):
    return F.max_pool2d(torch.from_numpy(m)[None, None].float(), 2 * r + 1, 1, r)[0, 0].numpy() > 0


def decouper(im, **demande):
    x = lire_contours(images=im, return_tensors='pt', **demande)
    r = contours(**x, multimask_output=False)
    return lire_contours.post_process_masks(r.pred_masks.float(), x['original_sizes'])[0][:, 0].numpy()


def redessiner_toits(im, lab):
    """Bords nets : SAM 2.1 redessine chaque morceau de toit à partir de sa boîte et de quatre points pris dedans."""
    W, H = im.size
    z, n = nd.label(lab == TOIT)
    morceaux = []
    for q in sorted(range(1, n + 1), key=lambda q: -(z == q).sum())[:4]:
        m = z == q
        if m.sum() < .012 * W * H:
            continue
        ys, xs = np.nonzero(m)
        d = nd.distance_transform_edt(m)
        points = []
        for _ in range(4):
            y, x = np.unravel_index(d.argmax(), d.shape)
            points.append([float(x), float(y)])
            yy, xx = np.ogrid[:H, :W]
            d = np.where((yy - y) ** 2 + (xx - x) ** 2 < (.18 * np.ptp(xs) + 4) ** 2, 0, d)
        morceaux.append((m, [float(xs.min()), float(ys.min()), float(xs.max()), float(ys.max())], points))
    if not morceaux:
        return lab
    masques = decouper(im, input_boxes=[[c[1] for c in morceaux]], input_points=[[c[2] for c in morceaux]], input_labels=[[[1] * 4 for _ in morceaux]])
    for (avant, _, _), m in zip(morceaux, masques):
        if (m & avant).sum() < .8 * (m | avant).sum():
            continue
        neuf = lab.copy()
        neuf[avant & ~m] = 255
        neuf[m & ((lab != CIEL) | elargir(avant, 3))] = TOIT
        vide = neuf == 255
        if vide.any():
            i = nd.distance_transform_edt(vide | (neuf == TOIT), return_distances=False, return_indices=True)
            neuf[vide] = neuf[i[0][vide], i[1][vide]]
        lab = neuf
    return lab


def poser_objets(im, lab, n):
    W, H = im.size
    G = max(W, H)
    k = 576 / min(W, H)
    x = lire_objets(images=im.resize((round(W * k), round(H * k)), Image.BICUBIC), text=A_CHERCHER, return_tensors='pt', do_resize=False)
    r = objets(**x)
    r.logits, r.pred_boxes = r.logits.float(), r.pred_boxes.float()
    r = lire_objets.post_process_grounded_object_detection(r, x.input_ids, threshold=.15, text_threshold=.15, target_sizes=[(H, W)])[0]
    boites = [b for b in zip(r['boxes'].tolist(), r['scores'].tolist(), r['text_labels']) if (b[0][2] - b[0][0]) * (b[0][3] - b[0][1]) < .35 * W * H]
    if not boites:
        return lab
    toit, tour, bandes = lab == TOIT, max(3, round(G * .008)), []
    for m, (b, sur, nom) in sorted(zip(decouper(im, input_boxes=[[b for b, _, _ in boites]]), boites), key=lambda q: -q[0].sum()):
        if m.sum() < 12 or m.sum() < .3 * (b[2] - b[0]) * (b[3] - b[1]):
            continue
        bord = elargir(m, tour) & ~m
        part = toit[bord].mean() if bord.any() else 0  # part de toit juste autour de l'objet
        if any(mot in nom for mot in ('edge', 'gutter', 'trim')):
            ys, xs = np.nonzero(m)
            cotes = np.sqrt(np.maximum(12 * np.linalg.eigvalsh(np.cov(np.stack([xs, ys]).astype(float))), 1)) if len(xs) > 30 else (1, 1)
            if cotes[1] > .06 * G and cotes[0] < .022 * G and cotes[1] > 5 * cotes[0] and (part > .15 or toit[m].mean() > .5):
                bandes.append(m)
        elif sur < (.2 if 'chimney' in nom else .24):
            continue
        elif 'chimney' in nom:
            if .04 < part < .85 and (sur > .24 or (n[CIEL] > .5 * n.sum(0))[bord].mean() > .15):
                lab[m] = CHEMINEE
        elif 'dish' in nom:
            if part > .3 and sur > .3:
                lab[m] = POSE
        else:
            # une fenêtre entourée de tuiles est une fenêtre de toit ; sinon elle est dans un mur
            lab[m] = POSE if part > .8 or ('solar' in nom and part > .5) else MUR
    for m in bandes:
        lab[m & (lab != CHEMINEE) & (lab != POSE)] = GOUTTIERE
    return lab


@torch.no_grad()
def etiqueter(im):
    with torch.autocast('cpu', dtype=torch.bfloat16):
        n = notes(im)
        # la note « toit » est basse (en concurrence avec « maison ») : échelle recalée photo par photo
        part = n[TOIT] / np.maximum(n.sum(0), .3)
        echelle = float(np.clip(np.quantile(part, .995), .16, .42))
        autres = n.copy()
        autres[TOIT] = 0
        lab = autres.argmax(0).astype(np.uint8)
        lab[part / echelle > .5] = TOIT
        return poser_objets(im, redessiner_toits(im, lab), n)


if __name__ == '__main__':
    k, pas = (int(v) for v in sys.argv[2:4]) if len(sys.argv) > 3 else (0, 1)
    for f in sorted(glob.glob(sys.argv[1] + '/*.jpg'))[k::pas]:
        sortie = f[:-4] + '_q.png'
        if not os.path.exists(sortie):
            Image.fromarray(etiqueter(Image.open(f).convert('RGB'))).save(sortie)
            print(sortie, flush=True)

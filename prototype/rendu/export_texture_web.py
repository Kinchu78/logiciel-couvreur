"""Exporte une texture pour l'appli web : python3 export_texture_web.py photo.jpg <id> ../../app/textures"""
import sys, json, numpy as np, cv2
sys.path.insert(0, __import__('os').path.dirname(__file__))
from prep_texture import prep
src, name, outdir = sys.argv[1], sys.argv[2], sys.argv[3]
npz = f'{outdir}/{name}.npz'
prep(src, npz)
d = np.load(npz, allow_pickle=True)
img = d['img']; strips = d['strips']; T = float(d['T']); joints = d['joints']
s = 64.0 / T
# keep only rows region
a0 = int(strips[0][0]); b1 = int(strips[-1][1])
img = img[a0:b1]
small = cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
cv2.imwrite(f'{outdir}/{name}.jpg', small, [cv2.IMWRITE_JPEG_QUALITY, 85])
rows = []
for (a, b), j in zip(strips, joints):
    j = [int(round(x*s)) for x in j]
    if len(j) >= 3:
        rows.append({'y0': int(round((a-a0)*s)), 'y1': int(round((b-a0)*s)), 'joints': j})
json.dump({'w': small.shape[1], 'h': small.shape[0], 'tileW': 64, 'rows': rows}, open(f'{outdir}/{name}.json', 'w'))
print(name, small.shape, len(rows), 'rangs utilisables')

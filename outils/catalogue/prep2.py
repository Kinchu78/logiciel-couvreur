"""Variante de prep_texture : rapport largeur/pureau attendu (tuiles à emboîtement)
et recadrage plus large pour les photos de face."""
import numpy as np, cv2
from scipy.signal import find_peaks

def pics(prof, lo, hi):
    ac = np.correlate(prof, prof, 'full')[len(prof)-1:]
    ac = ac / (ac[0] + 1e-9)
    pk, pr = find_peaks(ac, distance=8, height=0.0)
    pk = [p for p in pk if lo <= p <= hi]
    if not pk: return None, 0
    best = max(pk, key=lambda p: ac[p])
    return int(best), float(ac[best])

def prep(src, ratio, crop=0.9, plate=True):
    im = cv2.imread(src); h, w = im.shape[:2]
    g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32)
    s = cv2.resize(g, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
    best, ang = -1, 0.0; sh, sw = s.shape
    for a in np.arange(-30, 30.1, 0.5):
        R = cv2.warpAffine(s, cv2.getRotationMatrix2D((sw/2, sh/2), a, 1.0), (sw, sh))
        c = R[int(sh*0.25):int(sh*0.75), int(sw*0.25):int(sw*0.75)]
        pr = c.mean(axis=1); pr = pr - cv2.GaussianBlur(pr.reshape(-1,1), (0,0), 15).ravel()
        v = pr.var()
        if v > best: best, ang = v, float(a)
    M = cv2.getRotationMatrix2D((w/2, h/2), ang, 1.0)
    rot = cv2.warpAffine(im, M, (w, h), flags=cv2.INTER_CUBIC)
    # recadrage : sans les coins noirs de la rotation
    k = crop / (abs(np.cos(np.radians(ang))) + abs(np.sin(np.radians(ang))))
    cw, ch = int(w*k), int(h*k); x0, y0 = (w-cw)//2, (h-ch)//2
    rot = rot[y0:y0+ch, x0:x0+cw]
    L = cv2.cvtColor(rot, cv2.COLOR_BGR2GRAY).astype(np.float32)
    H, W = L.shape
    prof = L.mean(axis=1); prof = prof - cv2.GaussianBlur(prof.reshape(-1,1), (0,0), 60).ravel()
    colp = L[int(H*0.1):int(H*0.9)].mean(axis=0); colp = colp - cv2.GaussianBlur(colp.reshape(-1,1),(0,0),60).ravel()
    P, qp = pics(prof, 20, H//2)
    if P is None: return None
    # largeur attendue d'après le rapport de la fiche
    T0 = P * ratio
    # strips
    dy = np.diff(cv2.GaussianBlur(prof.reshape(-1,1), (0,0), 2).ravel())
    mins, _ = find_peaks(-dy, distance=int(P*0.7))
    strips = [(int(a), int(b)) for a, b in zip(mins[:-1], mins[1:]) if 0.8*P < b-a < 1.25*P]
    joints = []; widths = []
    for a, b in strips:
        band = L[a+int(0.3*(b-a)):b-int(0.1*(b-a))]
        cp = band.mean(axis=0); cp -= cv2.GaussianBlur(cp.reshape(-1,1),(0,0),40).ravel()
        j, _ = find_peaks(-cp, distance=max(5, int(T0*0.75)), prominence=cp.std()*0.6)
        joints.append(list(j)); widths += list(np.diff(j))
    if not widths: return None
    T = float(np.median(widths))
    clean = []
    for j in joints:
        jj = [int(j[0])] if len(j) else []
        for x in j[1:]:
            if x - jj[-1] > 0.75*T: jj.append(int(x))
        clean.append(jj)
    return dict(img=rot, strips=strips, joints=clean, T=T, P=P, ang=ang, T0=T0)

def export(src, name, outdir, ratio, dbg=None):
    best = None
    for crop in (0.95, 0.75):
        d = prep(src, ratio, crop)
        if d is None: continue
        rows = [(s, j) for s, j in zip(d['strips'], d['joints']) if len(j) >= 3]
        if best is None or len(rows) > best[0]: best = (len(rows), d)
    if best is None: return None
    d = best[1]
    img, strips, T = d['img'], d['strips'], d['T']
    s = 64.0 / T
    a0 = strips[0][0]; b1 = strips[-1][1]
    small = cv2.resize(img[a0:b1], None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    rows = []
    for (a, b), j in zip(strips, d['joints']):
        j = [int(round(x*s)) for x in j]
        if len(j) >= 3:
            rows.append({'y0': int(round((a-a0)*s)), 'y1': int(round((b-a0)*s)), 'joints': j})
    if dbg is not None:
        im = img.copy()
        for (a, b), j in zip(strips, d['joints']):
            cv2.line(im, (0, a), (im.shape[1], a), (255,255,0), 3)
            for x in j: cv2.line(im, (x, a), (x, b), (0,255,0), 3)
        cv2.imwrite(dbg, cv2.resize(im, (300, int(300*im.shape[0]/im.shape[1]))))
    info = {'w': small.shape[1], 'h': small.shape[0], 'tileW': 64, 'rows': rows}
    stats = dict(ang=d['ang'], P=d['P'], T=round(T), T0=round(d['T0']), ratioMesure=round(T/d['P'],2), rows=len(rows))
    return small, info, stats

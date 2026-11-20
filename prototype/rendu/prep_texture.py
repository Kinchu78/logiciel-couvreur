"""Preparation d'une texture de tuile a partir d'une photo fabricant :
redressement des rangs, decoupe en bandes de rang et reperage des joints."""
import sys, json, numpy as np, cv2
from scipy.signal import find_peaks

def prep(src, out_npz, crop_frac=0.7, dbg=None):
    im = cv2.imread(src); h, w = im.shape[:2]
    g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32)
    s = cv2.resize(g, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
    # angle des rangs : celui qui maximise le contraste du profil vertical moyen
    best, ang = -1, 0.0
    sh, sw = s.shape
    for a in np.arange(-30, 30.1, 0.5):
        R = cv2.warpAffine(s, cv2.getRotationMatrix2D((sw/2, sh/2), a, 1.0), (sw, sh))
        c = R[int(sh*0.25):int(sh*0.75), int(sw*0.25):int(sw*0.75)]
        pr = c.mean(axis=1); pr = pr - cv2.GaussianBlur(pr.reshape(-1,1), (0,0), 15).ravel()
        v = pr.var()
        if v > best: best, ang = v, float(a)
    M = cv2.getRotationMatrix2D((w/2, h/2), ang, 1.0)
    rot = cv2.warpAffine(im, M, (w, h), flags=cv2.INTER_CUBIC)
    cw, ch = int(w*crop_frac*0.75), int(h*crop_frac*0.75)
    x0, y0 = (w-cw)//2, (h-ch)//2
    rot = rot[y0:y0+ch, x0:x0+cw]
    L = cv2.cvtColor(rot, cv2.COLOR_BGR2GRAY).astype(np.float32)
    prof = L.mean(axis=1); prof -= cv2.GaussianBlur(prof.reshape(-1,1), (0,0), 60).ravel()
    ac = np.correlate(prof, prof, 'full')[len(prof)-1:]
    pk, _ = find_peaks(ac, distance=20); P = pk[0] if len(pk) else 100
    # bords de rang = gradient vertical negatif fort (bas d'une tuile -> ombre)
    dy = np.diff(cv2.GaussianBlur(prof.reshape(-1,1), (0,0), 2).ravel())
    mins, _ = find_peaks(-dy, distance=int(P*0.7))
    strips = []
    for a, b in zip(mins[:-1], mins[1:]):
        if 0.75*P < b-a < 1.3*P: strips.append((int(a), int(b)))
    # joints dans chaque bande
    joints = []; widths = []
    for a, b in strips:
        band = L[a+int(0.3*(b-a)):b-int(0.1*(b-a))]
        cp = band.mean(axis=0); cp -= cv2.GaussianBlur(cp.reshape(-1,1),(0,0),40).ravel()
        j, _ = find_peaks(-cp, distance=int(P*1.3), prominence=cp.std()*0.8)
        joints.append(j); widths += list(np.diff(j))
    T = float(np.median(widths))
    joints = [ [int(x) for x in j if True] for j in joints ]
    # filtre : garder joints espaces d'environ T
    clean = []
    for j in joints:
        jj = [j[0]] if len(j) else []
        for x in j[1:]:
            if 0.75*T < x-jj[-1] < 1.3*T: jj.append(x)
            elif x-jj[-1] >= 1.3*T: jj.append(x)
        clean.append(jj)
    np.savez_compressed(out_npz, img=rot, strips=np.array(strips), T=T, P=P,
                        joints=np.array([np.array(j) for j in clean], dtype=object), angle=ang)
    print(f"angle {ang:.1f} deg, pureau {P}px, largeur {T:.0f}px, {len(strips)} rangs")
    if dbg:
        d = rot.copy()
        for (a, b), j in zip(strips, clean):
            cv2.line(d, (0, a), (d.shape[1], a), (255,255,0), 3)
            for x in j: cv2.line(d, (x, a), (x, b), (0,255,0), 3)
        cv2.imwrite(dbg, cv2.resize(d, None, fx=0.3, fy=0.3))

if __name__ == "__main__":
    prep(sys.argv[1], sys.argv[2], dbg=sys.argv[3] if len(sys.argv) > 3 else None)

"""Prototype rendu avant/apres - approche B (pose geometrique d'une vraie tuile).
Aucune IA generative : polygones du pan (clics du couvreur), homographie, tuiles
generees a l'echelle reelle (fiche technique), couleurs prises sur la photo fabricant,
report de la lumiere de la photo d'origine."""
import json, sys, numpy as np, cv2

rng = np.random.default_rng(7)

def load_palette(src, box=None, n=4000, drop_dark=0.15):
    im = cv2.imread(src, cv2.IMREAD_COLOR)
    if box: x0,y0,x1,y1 = box; im = im[y0:y1, x0:x1]
    s = 1000 / max(im.shape[:2]); im = cv2.resize(im, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    loc = cv2.blur(im, (7,7)).reshape(-1,3).astype(np.float32)
    idx = rng.choice(len(loc), n); c = loc[idx]
    lum = c @ np.array([0.114,0.587,0.299]); c = c[lum > np.quantile(lum, drop_dark)]
    hp = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32)
    hp = hp - cv2.GaussianBlur(hp, (0,0), 3); hp /= (hp.std()+1e-6)
    return c, hp

def tile_texture(spec, W, R, ppm, palette, grain):
    """Texture du pan en coordonnees plan (m) avec marge."""
    m = spec.get("margin", 1.0)
    w, h = int((W+2*m)*ppm), int((R+2*m)*ppm)
    tex = np.zeros((h, w, 3), np.float32); shade = np.ones((h, w), np.float32)
    tw, pu = spec["largeur"]*ppm, spec["pureau"]*ppm
    nrow = int(h/pu)+2
    for r in range(nrow):
        y0 = r*pu
        off = (r % 2)*tw*spec.get("decalage", 0.5)
        x = -off - rng.uniform(0, 0.2)*tw*spec.get("irreg", 1)
        while x < w:
            tw_i = tw*(1+rng.normal(0, 0.01*spec.get("irreg",1)))
            col = palette[rng.integers(len(palette))]
            xa, xb = int(round(x)), int(round(x+tw_i)); ya, yb = int(round(y0)), int(round(y0+pu))
            xa_, xb_ = max(xa,0), min(xb,w); ya_, yb_ = max(ya,0), min(yb,h)
            if xb_ > xa_ and yb_ > ya_:
                tex[ya_:yb_, xa_:xb_] = col
                # leger galbe / variation interne
                gy = np.linspace(-1, 1, yb-ya)[ya_-ya:yb_-ya, None]
                shade[ya_:yb_, xa_:xb_] *= 1 + spec.get("galbe", 0.04)*(-gy) + rng.normal(0, 0.03)
                shade[ya_:yb_, max(xa,0):min(xa+max(1,int(0.004*ppm)),w)] *= 0.45  # joint vertical
            x += tw_i
        # ombre portee du rang superieur (nez de tuile) sur le haut du rang
        sh = max(2, int(spec.get("ombre", 0.15)*pu))
        ya = int(round(y0))
        for k in range(sh):
            yy = ya + k
            if 0 <= yy < h: shade[yy] *= 0.42 + 0.58*(k/sh)**0.7
        # epaisseur du nez (bas de tuile) legerement eclairee
        yy = int(round(y0+pu)) - 1
        if 0 <= yy < h: shade[yy] *= 1.12
    # grain de surface pris sur la photo fabricant
    gh, gw = grain.shape
    reps = (int(np.ceil(h/gh)), int(np.ceil(w/gw)))
    g = np.tile(grain, reps)[:h, :w]
    g = cv2.resize(cv2.resize(g, None, fx=0.5, fy=0.5), (w, h))
    tex *= (shade*(1+0.06*g))[..., None]
    if spec.get("faitage", True):
        fh = int(spec.get("faitiere_h", 0.18)*ppm); y0 = int(m*ppm)
        fcol = np.median(palette, axis=0)*0.92
        prof = np.sin(np.linspace(0.15, np.pi-0.15, fh))**0.6
        band = fcol[None,None,:]*(0.7+0.45*prof)[:,None,None]*np.ones((1,w,1))
        L = int(0.42*ppm)
        for x in range(int(rng.uniform(0,L)), w, L): band[:, x:x+max(2,int(0.02*ppm))] *= 0.55
        tex[y0:y0+fh] = band
    return tex, m

def photo_texture(spec, W, R, ppm):
    """Texture du pan construite avec les vraies bandes de rang de la photo fabricant."""
    d = np.load(spec["npz"], allow_pickle=True)
    img = d["img"].astype(np.float32); strips = d["strips"]; T = float(d["T"]); joints = d["joints"]
    m = spec.get("margin", 1.0)
    w, h = int((W+2*m)*ppm), int((R+2*m)*ppm)
    tw, pu = spec["largeur"]*ppm, spec["pureau"]*ppm
    sx = tw/T
    tex = np.zeros((h, w, 3), np.float32)
    usable = [i for i in range(len(strips)) if len(joints[i]) >= 3]
    nrow = int(np.ceil(h/pu))+1
    for r in range(nrow):
        y0 = int(round(r*pu)); y1 = min(h, int(round((r+1)*pu)))
        if y1 <= y0: continue
        x = -(r % 2)*tw*0.5 - rng.uniform(0, 1)*tw
        while x < w:
            i = usable[rng.integers(len(usable))]; a, b = strips[i]; j = joints[i]
            k0 = rng.integers(0, len(j)-1); k1 = rng.integers(k0+1, len(j))
            seg = img[a:b, j[k0]:j[k1]]
            sw = max(1, int(round(seg.shape[1]*sx)))
            seg = cv2.resize(seg, (sw, y1-y0), interpolation=cv2.INTER_AREA)
            xa = int(round(x)); xb = xa+sw
            ca, cb = max(xa, 0), min(xb, w)
            if cb > ca: tex[y0:y1, ca:cb] = seg[:, ca-xa:cb-xa]
            x += sw
    if spec.get("faitage", True):
        fh = int(spec.get("faitiere_h", 0.16)*ppm); y0 = int(m*ppm)
        fcol = np.median(tex[y0:].reshape(-1,3), axis=0)*spec.get("faitiere_teinte", 0.8)
        prof = np.sin(np.linspace(0.2, np.pi-0.2, fh))**0.5
        band = fcol[None,None,:]*(0.6+0.5*prof)[:,None,None]*np.ones((1,w,1))
        band *= (1+rng.normal(0,0.04,(1,w,1))).repeat(1,0)
        L = int(0.42*ppm)
        for x in range(int(rng.uniform(0,L)), w, L): band[:, x:x+max(2,int(0.025*ppm))] *= 0.5
        tex[y0:y0+fh] = band
        tex[y0+fh:y0+fh+max(2,int(0.03*ppm))] *= 0.45
    return tex, m

def run(cfg_path):
    cfg = json.load(open(cfg_path))
    img = cv2.imread(cfg["photo"]); H, Wimg = img.shape[:2]
    face = cfg["pan"]
    Wm, Rm = face["largeur_m"], face["rampant_m"]
    spec = json.load(open(cfg["tuile"]))
    pal, grain = load_palette(spec["texture_src"], spec.get("texture_box"))
    ppm = cfg.get("ppm", 150); ss = 2
    if "npz" in spec: tex, m = photo_texture(spec, Wm, Rm, ppm)
    else: tex, m = tile_texture(spec, Wm, Rm, ppm, pal, grain)
    # anti-crenelage : flou adapte au facteur de reduction
    dens = np.linalg.norm(np.float32(face["quad"][1])-np.float32(face["quad"][0]))/Wm*ss
    sig = 0.5*max(ppm/dens, 1.0)
    tex = cv2.GaussianBlur(tex, (0,0), sig)
    src = np.float32([[m,m],[m+Wm,m],[m+Wm,m+Rm],[m,m+Rm]])*ppm
    dst = np.float32(face["quad"])*ss
    Hm = cv2.getPerspectiveTransform(src, dst)
    warped = cv2.warpPerspective(tex, Hm, (Wimg*ss, H*ss), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE)
    warped = cv2.resize(warped, (Wimg, H), interpolation=cv2.INTER_AREA)
    # masque : pan - exclusions
    mask = np.zeros((H, Wimg), np.uint8)
    cv2.fillPoly(mask, [np.int32(face["polygone"])], 255)
    for ex in cfg.get("exclusions", []): cv2.fillPoly(mask, [np.int32(ex)], 0)
    if cfg.get("occultants_clairs"):
        # elements clairs devant un toit sombre (echafaudage, panneaux)
        gry = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32)
        thr = np.median(gry[mask > 0]) + cfg.get("occ_ecart", 40)
        occ = (gry > thr).astype(np.uint8)*255
        n, lab, st, _ = cv2.connectedComponentsWithStats(occ, 8)
        keep = np.zeros(n, bool)
        for i in range(1, n):
            keep[i] = st[i, cv2.CC_STAT_AREA] >= 40 or max(st[i, cv2.CC_STAT_WIDTH], st[i, cv2.CC_STAT_HEIGHT]) >= 25
        occ = (keep[lab]).astype(np.uint8)*255
        occ = cv2.dilate(occ, np.ones((3,3),np.uint8), iterations=cfg.get("occ_dil",1))
        cv2.imwrite(cfg["sortie"].replace(".jpg","_occ.png"), occ)
        mask[occ > 0] = 0
    if cfg.get("occultants_auto"):
        # echafaudage / panneaux devant le toit : gris clair peu sature, ou bleu (filet)
        hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
        hh, ss_, vv = hsv[...,0].astype(int), hsv[...,1].astype(int), hsv[...,2].astype(int)
        occ = ((ss_ < cfg.get('occ_sat', 38)) & (vv > 95) & ~((hh >= 12) & (hh <= 40) & (ss_ > 25))) | ((hh > 95) & (hh < 130) & (ss_ > 80))
        occ = occ.astype(np.uint8)*255
        occ = cv2.morphologyEx(occ, cv2.MORPH_OPEN, np.ones((2,2),np.uint8))
        occ = cv2.dilate(occ, np.ones((3,3),np.uint8))
        cv2.imwrite(cfg["sortie"].replace(".jpg","_occ.png"), occ)
        mask[occ > 0] = 0
    maskf = cv2.GaussianBlur(mask.astype(np.float32)/255, (0,0), 0.8)
    # report de lumiere : luminance basse frequence de la photo d'origine
    L = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)[...,0].astype(np.float32)
    mk = (mask > 0).astype(np.float32); sig = cfg.get("sigma_lumiere", 10)
    Lb = cv2.GaussianBlur(L*mk, (0,0), sig) / (cv2.GaussianBlur(mk, (0,0), sig)+1e-4)
    ref = np.median(Lb[mask > 0])
    ratio = np.clip((Lb/ref), 0.35, 1.5)**cfg.get("force_lumiere", 1.0)
    out_roof = warped*ratio[...,None]*cfg.get("exposition", 1.0)
    gray = out_roof.mean(axis=2, keepdims=True)
    out_roof = gray + (out_roof-gray)*cfg.get("saturation", 1.0)
    out_roof = cv2.GaussianBlur(out_roof, (0,0), cfg.get("flou_camera", 0.5))
    out_roof += rng.normal(0, 2.0, out_roof.shape)
    out = img.astype(np.float32)*(1-maskf[...,None]) + out_roof*maskf[...,None]
    # petits pans (chapeaux de lucarnes) : transfert de couleur sur la structure existante
    target = np.median(pal, axis=0)
    for poly in cfg.get("recolor", []):
        pm = np.zeros((H, Wimg), np.uint8); cv2.fillPoly(pm, [np.int32(poly)], 255)
        pmf = cv2.GaussianBlur(pm.astype(np.float32)/255, (0,0), 0.8)
        g = img.astype(np.float32).mean(axis=2); gm = np.median(g[pm > 0])
        rec = target[None,None,:]*np.clip(g/gm, 0.3, 1.8)[...,None]*cfg.get("exposition",1.0)
        gr = rec.mean(axis=2, keepdims=True); rec = gr + (rec-gr)*cfg.get("saturation", 1.0)
        out = out*(1-pmf[...,None]) + rec*pmf[...,None]
    out = np.clip(out, 0, 255).astype(np.uint8)
    cv2.imwrite(cfg["sortie"], out, [cv2.IMWRITE_JPEG_QUALITY, 92])
    return img, out

if __name__ == "__main__":
    run(sys.argv[1])

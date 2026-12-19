"""Construit le grand catalogue : textures (app/textures) + données (app/js/catalogue-wb.js)."""
import json, re, os, sys, unicodedata, cv2, numpy as np
sys.path.insert(0, '/home/user/work')
APP = '/home/user/logiciel-couvreur/app'
mods = json.load(open('/home/user/work/wb/modeles.json'))
prods = {e['id']: e for e in json.load(open('/home/user/work/wb/produits.json'))}
idx = {e['pid']: e for e in json.load(open('/home/user/work/dl_index.json'))}
st = json.load(open('/home/user/work/tex_stats.json'))

def slug(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode()
    return re.sub(r'[^A-Za-z0-9]+', '_', s).strip('_')

# modèles déjà présents dans l'appli (chantiers enregistrés)
ID_EXISTANT = {'Pommard': '1PO', 'Eminence': '1EM', 'Montchanin Losangée': '1MO', 'Alegra': 'ALEGRA'}
EXCLUS_MODELE = {'Datura'}  # bardage, pas de lattage sur la fiche
EXCLUS_PHOTO = {'Losangee__Rouge_Naturel'}  # la photo est un document, pas une toiture
REFUS_PHOTO = {'Montchanin_Losangee__Vieilli_Bourgogne', 'Santenay__Vieilli_Bourgogne'}
ACCEPTE_PHOTO = {'Elfino__Ardoise', 'Elfino__Gris_Agate', 'Nueva__Ardoise', 'Nueva__Gris_titane', 'Nueva__Noir_titane'}
DONNEUR_AUTRE = {'Plate Origine': 'Pommard', 'Montchanin Losangée': 'Losangée', 'Santenay': 'Alegra'}
FAMILLE = {'Actua': 'emboitement', 'Rully': 'emboitement'}
POSE_CROISEE = {'Actua', 'Nueva', 'Giverny PV', 'Montchanin Losangée'}
# textures déjà validées dans l'appli : nom de coloris -> id existant
EXIST_TEX = {
    ('Pommard', 'Aurore'): '1PO_Pommard_Aurore', ('Pommard', 'Dune'): '1PO_Pommard_Dune',
    ('Pommard', "Panaché d'Automne"): '1PO_Pommard_Panache_Automne', ('Pommard', 'Sablé Bourgogne'): '1PO_Pommard_Sable_Bourgogne',
    ('Pommard', 'Sablé Lauze'): '1PO_Pommard_Sable_Lauze', ('Pommard', 'Sablé Normand'): '1PO_Pommard_Sable_Normand',
    ('Eminence', 'Ardoisé Irisé'): '1EM_Eminence_Ardoise_Irise', ('Eminence', 'Brun Foncé'): '1EM_Eminence_Brun',
    ('Eminence', 'Longchamp'): '1EM_Eminence_Longchamp', ('Eminence', 'Rouge Flammé'): '1EM_Eminence_Rouge_Flamme',
    ('Eminence', 'Sablé Bourgogne'): '1EM_Eminence_Sable_Bourgogne',
}

def stats_lab(img, centre=0.6):
    h, w = img.shape[:2]
    a, b = int(h * (1 - centre) / 2), int(w * (1 - centre) / 2)
    lab = cv2.cvtColor(img[a:h - a, b:w - b], cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float32)
    return lab.mean(0), lab.std(0) + 1e-3

def recolorer(src, cible_photo):
    mt, sdt = stats_lab(cible_photo)
    md, sdd = stats_lab(src, 1.0)
    lab = cv2.cvtColor(src, cv2.COLOR_BGR2LAB).astype(np.float32)
    k = np.clip(sdt / sdd, 0.6, 1.6)
    lab = (lab - md) * k + mt
    return cv2.cvtColor(np.clip(lab, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)

def famille(m):
    return FAMILLE.get(m['modele'], m['famille'])

def mode(m):
    if famille(m) == 'plate': return 'plate'
    return 'croise' if m['modele'] in POSE_CROISEE else 'droit'

def accepte(tid, m):
    if tid in EXCLUS_PHOTO or tid in REFUS_PHOTO or tid not in st: return False
    if tid in ACCEPTE_PHOTO: return True
    s = st[tid]
    pm = (float(m['pmin']) + float(m['pmax'])) / 2
    ratio = float(m['lu']) / pm
    tol = 0.2 if famille(m) == 'plate' else 0.12
    return s['rows'] >= 2 and abs(s['ratioMesure'] / ratio - 1) < tol

def fr(x): return ('%g' % round(float(x), 1)).replace('.', ',')

def r1(x): return round(float(x) + 1e-9, 1)

sortie = []
textures_ok = {}  # modele -> [(tid_app, img_tex, info, moyenne)]
plan = []
for m in mods:
    if m['modele'] in EXCLUS_MODELE: continue
    mid = ID_EXISTANT.get(m['modele']) or ('WB_' + slug(m['modele']).upper())
    plan.append((m, mid))
    for c in m['coloris']:
        nom, pid = c[0], c[3]
        e = idx.get(pid)
        if not e or e['id'] in EXCLUS_PHOTO: continue
        tid = e['id']
        if (m['modele'], nom) in EXIST_TEX:
            app_id = EXIST_TEX[(m['modele'], nom)]
            img = cv2.imread(f'{APP}/textures/{app_id}.jpg')
            textures_ok.setdefault(m['modele'], []).append((app_id, img, json.load(open(f'{APP}/textures/{app_id}.json'))))
        elif accepte(tid, m):
            img = cv2.imread(f'/home/user/work/tex/{tid}.jpg')
            textures_ok.setdefault(m['modele'], []).append((tid, img, json.load(open(f'/home/user/work/tex/{tid}.json'))))

def moy(img): return stats_lab(img, 1.0)[0]

rapport = []
for m, mid in plan:
    fam = famille(m)
    pmin, pmax = float(m['pmin']) / 10, float(m['pmax']) / 10
    lu = float(m['lu']) / 10
    q = m['q']
    if fam == 'plate':
        opts = sorted({r1(pmax), r1((pmin + pmax) / 2), r1(pmin)}, reverse=True)
        pureau = r1((pmin + pmax) / 2)
        parM2 = {'%g' % p: round(10000 / (p * lu)) for p in opts}
        acc = {'faitiere': 3, 'aretier': 3, 'rive': round(100 / (2 * pureau)), 'egout': round(100 / lu), 'noue': round(100 / pureau)}
    else:
        opts = [] if pmin != pmax else [r1(pmax)]
        pureau = r1(pmax)
        parM2 = {'%g' % r1(pmax): q} if q else None
        acc = {'faitiere': 2.5, 'aretier': 2.5, 'rive': round(100 / pureau, 1), 'egout': 0, 'noue': 0}
    dims = m['dims']
    desc = ('Tuile plate' if fam == 'plate' else 'Tuile à emboîtement')
    if dims and len(dims) == 2:
        L, l = sorted(dims, reverse=True)
        desc += f' {fr(l/10)} × {fr(L/10)} cm'
    dens = q or round(10000 / (pureau * lu), 1)
    desc += f', env. {fr(dens)} au m²'
    coloris = []
    donneurs = textures_ok.get(m['modele']) or textures_ok.get(DONNEUR_AUTRE.get(m['modele'], ''), [])
    approx_modele = m['modele'] not in textures_ok
    for c in m['coloris']:
        nom, pid = c[0], c[3]
        e = idx.get(pid)
        if not e or e['id'] in EXCLUS_PHOTO: continue
        tid = e['id']
        if (m['modele'], nom) in EXIST_TEX:
            coloris.append({'id': EXIST_TEX[(m['modele'], nom)], 'nom': nom})
            continue
        app_id = f'{mid}_{slug(nom)}'
        photo = cv2.imread(e['f'])
        propre = [d for d in textures_ok.get(m['modele'], []) if d[0] == tid]
        if propre:
            _, img, info = propre[0]
            approx = None
        elif donneurs:
            cible = moy(photo)
            _, dimg, info = min(donneurs, key=lambda d: np.linalg.norm(moy(d[1])[1:] - cible[1:]) + 0.3 * abs(moy(d[1])[0] - cible[0]))
            img = recolorer(dimg, photo)
            approx = 'modele' if approx_modele else 'coloris'
        else:
            rapport.append(f'sans texture : {m["modele"]} {nom}')
            continue
        info = {k: v for k, v in info.items() if k in ('w', 'h', 'tileW', 'rows')}
        info['mode'] = mode(m)
        cv2.imwrite(f'{APP}/textures/{app_id}.jpg', img, [cv2.IMWRITE_JPEG_QUALITY, 85])
        json.dump(info, open(f'{APP}/textures/{app_id}.json', 'w'))
        ent = {'id': app_id, 'nom': nom}
        if approx: ent['approx'] = approx
        coloris.append(ent)
        rapport.append(f'{app_id} {"(approx " + approx + ")" if approx else ""}')
    p0 = prods.get(m['coloris'][0][3], {})
    sortie.append({
        'id': mid, 'nom': m['modele'], 'marque': {'Aleonard': 'Aléonard'}.get(m['marque'], m['marque']), 'famille': fam,
        'description': desc,
        'pureauOptions': opts, 'pureau': pureau, 'pureauMin': r1(pmin), 'pureauMax': r1(pmax),
        'largeurUtile': r1(lu), 'parM2': parM2, 'masse': m['masse'],
        'pente': (m.get('pente') or '').replace('\ufeff', '').strip() or None,
        'accessoires': acc,
        'aVerifier': 'Accessoires : valeurs courantes, à vérifier sur la fiche',
        'source': f'Fiche produit {m["marque"]} {m["modele"]} (wienerberger.fr)',
        'lien': 'https://www.wienerberger.fr' + p0.get('url', ''),
        'secteur': any(prods.get(c[3], {}).get('zone') for c in m['coloris']),
        'coloris': coloris,
    })

# modes pour les textures déjà présentes (plates)
for f in os.listdir(f'{APP}/textures'):
    if f.endswith('.json') and (f.startswith('1PO_') or f.startswith('1EM_')):
        d = json.load(open(f'{APP}/textures/{f}'))
        if 'mode' not in d:
            d['mode'] = 'plate'; json.dump(d, open(f'{APP}/textures/{f}', 'w'))

sortie.sort(key=lambda x: (x['marque'], x['nom']))
js = ('// Généré à partir des fiches produits Terreal, Koramic et Aléonard publiées sur wienerberger.fr\n'
      '// (catalogue toiture, secteur Yvelines / Val-d\'Oise, plus Losangée et Tradi 12). Ne pas modifier à la main :\n'
      '// relancer le script de construction du catalogue.\n'
      'export const MODELES_WB = ' + json.dumps(sortie, ensure_ascii=False, indent=1) + ';\n')
open(f'{APP}/js/catalogue-wb.js', 'w').write(js)
print('\n'.join(rapport))
print(len(sortie), 'modèles', sum(len(x['coloris']) for x in sortie), 'coloris')

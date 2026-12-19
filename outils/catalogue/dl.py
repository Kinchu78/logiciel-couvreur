import json, re, os, subprocess, unicodedata
p = json.load(open('/home/user/work/wb/produits.json'))
def slug(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii','ignore').decode()
    return re.sub(r'[^A-Za-z0-9]+','_',s).strip('_')
out = []
for e in p:
    m = re.findall(r'(\S+lg-5\S+)\s+1400w', e.get('tex_lg') or '')
    if not m: print('pas de tex', e['titre']); continue
    url = 'https://www.wienerberger.fr' + m[0]
    nid = slug(e['modele']) + '__' + slug(e['coloris'])
    f = f'/home/user/work/dl/{nid}.jpg'
    if not os.path.exists(f):
        r = subprocess.run(['curl','-sSf','-o',f,url])
        if r.returncode: print('échec', nid); continue
    out.append({'id': nid, 'modele': e['modele'], 'coloris': e['coloris'], 'marque': e['marque'], 'pid': e['id'], 'zone': e.get('zone'), 'f': f})
json.dump(out, open('/home/user/work/dl_index.json','w'), ensure_ascii=False, indent=0)
print(len(out))

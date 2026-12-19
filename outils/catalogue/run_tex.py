import json, sys, cv2, os
sys.path.insert(0, '/home/user/work')
from prep2 import export
mods = json.load(open('/home/user/work/wb/modeles.json'))
idx = json.load(open('/home/user/work/dl_index.json'))
bypid = {e['pid']: e for e in idx}
os.makedirs('/home/user/work/tex', exist_ok=True); os.makedirs('/home/user/work/dbg', exist_ok=True)
res = {}
for m in mods:
    if not m['pmin'] or not m['lu']: continue
    pm = (float(m['pmin']) + float(m['pmax'])) / 2
    ratio = float(m['lu']) / pm
    for c in m['coloris']:
        e = bypid.get(c[3])
        if not e: continue
        r = export(e['f'], e['id'], None, ratio, dbg=f'/home/user/work/dbg/{e["id"]}.jpg')
        if r is None: print('ECHEC', e['id']); continue
        small, info, st = r
        cv2.imwrite(f'/home/user/work/tex/{e["id"]}.jpg', small, [cv2.IMWRITE_JPEG_QUALITY, 85])
        json.dump(info, open(f'/home/user/work/tex/{e["id"]}.json', 'w'))
        res[e['id']] = st
        print(e['id'], 'ratio fiche', round(ratio,2), st)
json.dump(res, open('/home/user/work/tex_stats.json','w'), indent=0)

import json,re,html,collections
P=json.load(open('produits.json'))
LAB=['Longueur x largeur (mm)','Lattage maxi (mm)','Lattage mini (mm)','Lattage moyen (mm)','Largeur utile moyenne (mm)','Quantité au lattage max (m²)','Poids unitaire (kg)','Quantité par palette (pièces)','Norme','Pente minimum* (degrés)']
BASE=['Actua','Alegra','Côte Fleurie PV','Datura','Elfino','Elysée','Eminence','Giverny PV','Montchanin Losangée','Losangée','Montespan MH','Nueva','Panne TFP','Plate 301','Plate Origine','Plate de France','Pommard','Périgord Bastide','Rully','Saint-Vincent Ecaille','Saint-Vincent Rectangulaire','Santenay','Tempête 44','Tradi 12','Ultima plus','VHV V']
def f(x):
    try: return float(str(x).replace(',','.').replace('°','').strip())
    except: return None
for p in P:
    s=open('pages/%s.html'%p['id']).read()
    t=re.sub(r'<script.*?</script>|<style.*?</style>','',s,flags=re.S)
    L=[l.strip() for l in html.unescape(re.sub(r'<[^>]+>','\n',t)).split('\n') if l.strip()]
    i0=L.index('Caractéristiques techniques'); i1=L.index('Accessoires',i0) if 'Accessoires' in L[i0:] else i0+60
    seg=L[i0+1:i1]
    spec={}
    for k,l in enumerate(seg):
        if l in LAB and l not in spec:
            j=k+1
            while j<len(seg) and seg[j]==l: j+=1
            if j<len(seg) and seg[j] not in LAB: spec[l]=seg[j]
    p['spec']=spec
    p['modele']=next(b for b in BASE if p['titre'].startswith(b+' ') or p['titre']==b)
    p['coloris']=p['titre'][len(p['modele']):].strip()
M=collections.OrderedDict()
for p in sorted(P,key=lambda p:p['modele']): M.setdefault(p['modele'],[]).append(p)
res=[]
for m,ps in M.items():
    s=ps[0]['spec']
    dims=[f(v) for v in re.findall(r'[\d,]+',s.get('Longueur x largeur (mm)',''))]
    lu=f(s.get('Largeur utile moyenne (mm)')) or (dims[1] if len(dims)>1 else None)
    q=f(s.get('Quantité au lattage max (m²)'))
    lmin,lmoy,lmax=[f(s.get(k)) for k in ('Lattage mini (mm)','Lattage moyen (mm)','Lattage maxi (mm)')]
    vals=[v for v in (lmin,lmoy,lmax) if v]
    calc = 1000/(q*lu)*1000 if q and lu else None  # mm
    if vals:
        pmax=max(vals); pmin=min(vals)
        if calc and abs(pmax-calc)/calc>0.2: pmax=pmin=round(calc)
    else: pmax=pmin=round(calc) if calc else None
    plate = 'plate' in (ps[0]['desc']+m).lower() or (lu and lu<190 and pmax and pmax<160)
    res.append(dict(modele=m,marque=ps[0]['marque'],famille='plate' if plate else 'emboitement',desc=ps[0]['desc'],dims=dims,lu=lu,q=q,pmin=pmin,pmax=pmax,masse=f(s.get('Poids unitaire (kg)')),pente=s.get('Pente minimum* (degrés)'),coloris=[(p['coloris'],p['tex'],p['tex_lg'],p['id'],p['url']) for p in ps],acc=ps[0]['acc']))
    print(f"{m:28s} {res[-1]['famille']:11s} lu={lu} q={q} pureau={pmin}-{pmax} calc={calc and round(calc)} n={len(ps)}")
json.dump(res,open('modeles.json','w'),ensure_ascii=False,indent=1)

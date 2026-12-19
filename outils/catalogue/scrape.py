import json, re, html, subprocess, time, os
E=json.load(open('all.json'))
def zone(e): return any(t.endswith('yvelines-78') or 'val-d' in t for t in e['tags'])
sel=[e for e in E if zone(e) or 'Losang' in e['title'] or 'Tradi 12' in e['title']]
print(len(sel))
os.makedirs('pages',exist_ok=True)
out=[]
for e in sel:
    f='pages/%s.html'%e['id']
    if not os.path.exists(f):
        subprocess.run(['curl','-s','-A','Mozilla/5.0','-o',f,'https://www.wienerberger.fr'+e['productURL']])
        time.sleep(0.3)
    s=open(f).read()
    t=re.sub(r'<script.*?</script>|<style.*?</style>','',s,flags=re.S)
    L=[l.strip() for l in html.unescape(re.sub(r'<[^>]+>','\n',t)).split('\n') if l.strip()]
    spec={}
    if 'Caractéristiques techniques' in L:
        i=L.index('Caractéristiques techniques')+1
        while i < len(L)-2 and L[i] not in ('Accessoires','\ufeff'):
            if L[i]==L[i+1]: spec[L[i]]=L[i+2]; i+=3
            else: i+=1
    acc=[]
    if 'Accessoires' in L:
        i=L.index('Accessoires')+1
        while i<len(L) and len(acc)<80 and not L[i].startswith(('Produits associés','Vous aimerez','Découvrez','Nos services')): acc.append(L[i]); i+=1
    desc=''
    if 'Description' in L: desc=L[L.index('Description')+1]
    brand=[t.split('/')[-1] for t in e['tags'] if 'Productbrand' in t]
    tex=e['assetPath'].split('/')[-1]
    big=[u for u in re.findall(r'"(/var/commerce[^"]+/lg-5/[^"]+)"',s) if tex in u]
    out.append(dict(id=e['id'],titre=e['title'],url=e['productURL'],marque=brand[0] if brand else '',desc=desc,spec=spec,acc=acc[:60],tex=tex,tex_lg=big[0] if big else e['assetPath'],zone=zone(e)))
json.dump(out,open('produits.json','w'),ensure_ascii=False,indent=1)

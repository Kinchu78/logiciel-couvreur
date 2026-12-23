// node outils/banc/lancer.js scenarios.json dossier_sortie   (serveur http sur app/ au port 8080)
const { chromium } = require('playwright');
const fs = require('fs');
const [,, fichier, sortie] = process.argv;
(async () => {
  const scs = JSON.parse(fs.readFileSync(fichier, 'utf8'));
  fs.mkdirSync(sortie, { recursive: true });
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 800, height: 600 } })).newPage();
  const logs = []; p.on('pageerror', e => logs.push('ERR ' + e.message)); p.on('console', m => { if (m.type() === 'error') logs.push(m.text()); });
  await p.goto('http://localhost:8080/banc.html');
  await p.waitForFunction(() => document.querySelector('#etat').textContent === 'ok');
  const filtre = process.env.SEUL ? process.env.SEUL.split(',') : null;
  for (const sc of scs) {
    if (filtre && !filtre.includes(sc.nom)) continue;
    const r = await p.evaluate(async (s) => { const r = await window.lancer(s); delete r.facesAuto; return r; }, sc);
    for (const k of ['avant', 'auto', 'toutes', 'faces', 'apres', 'rangs', 'complet', 'pose']) if (r[k]) fs.writeFileSync(`${sortie}/${sc.nom}_${k}.jpg`, Buffer.from(r[k].split(',')[1], 'base64'));
    for (const [id, u] of Object.entries(r.rendus || {})) fs.writeFileSync(`${sortie}/${sc.nom}_${id}.jpg`, Buffer.from(u.split(',')[1], 'base64'));
    console.log(sc.nom, r.ms + ' ms', r.journal.join(' | '));
    if (r.facesDbg) { fs.writeFileSync(`${sortie}/${sc.nom}_faces.json`, JSON.stringify(r.facesDbg)); }
    if (r.mesures) { fs.writeFileSync(`${sortie}/${sc.nom}_mesures.json`, JSON.stringify(r.mesures)); }
  }
  if (logs.length) console.log(logs.join('\n'));
  await b.close();
})();

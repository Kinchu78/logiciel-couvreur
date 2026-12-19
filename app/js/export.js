// Export de la liste : CSV (tableur, Invoice Simple) et PDF (client, devis).

const nombreFr = (n) => String(n).replace('.', ',');

export function csvListe(resultat) {
  const esc = (s) => {
    s = String(s ?? '');
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lignes = [['Désignation', 'Quantité', 'Unité', 'Catégorie', 'Détail du calcul']];
  for (const l of resultat.lignes) lignes.push([l.designation, nombreFr(l.quantite), l.unite, l.categorie, l.detail]);
  return '\ufeff' + lignes.map((r) => r.map(esc).join(';')).join('\r\n') + '\r\n';
}

export function texteListe(resultat) {
  return resultat.lignes.map((l) => `${l.designation} : ${nombreFr(l.quantite)} ${l.unite}`).join('\n');
}

export async function partagerFichier(blob, nom) {
  const fichier = new File([blob], nom, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [fichier] })) {
    try {
      await navigator.share({ files: [fichier], title: nom });
      return 'partage';
    } catch (e) {
      if (e.name === 'AbortError') return 'annule';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nom;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return 'telecharge';
}

let jspdfPromesse = null;
function chargerJsPDF() {
  if (window.jspdf) return Promise.resolve(window.jspdf);
  jspdfPromesse ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/jspdf.umd.min.js';
    s.onload = () => resolve(window.jspdf);
    s.onerror = () => { jspdfPromesse = null; reject(new Error('jsPDF introuvable')); };
    document.head.appendChild(s);
  });
  return jspdfPromesse;
}

async function logoPng() {
  const img = new Image();
  img.src = 'img/avantoit_logo_couleur.svg';
  await img.decode();
  const c = document.createElement('canvas');
  c.width = 880; c.height = 240;
  c.getContext('2d').drawImage(img, 0, 0, 880, 240);
  return c.toDataURL('image/png');
}

function jpeg(canvas, maxW = 1400) {
  const s = Math.min(1, maxW / canvas.width);
  const c = document.createElement('canvas');
  c.width = Math.round(canvas.width * s); c.height = Math.round(canvas.height * s);
  c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
  return { data: c.toDataURL('image/jpeg', 0.85), w: c.width, h: c.height };
}

// chantier : { nom, client, adresse }, avant/apres : canvas (ou null)
export async function pdfChantier({ chantier, tuileLibelle, resultat, avant, apres }) {
  const { jsPDF } = await chargerJsPDF();
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const PW = 210, M = 14;
  let y = M;
  try { doc.addImage(await logoPng(), 'PNG', M, y, 44, 12); } catch { /* logo facultatif */ }
  doc.setFontSize(9); doc.setTextColor(110);
  doc.text(new Date().toLocaleDateString('fr-FR'), PW - M, y + 5, { align: 'right' });
  y += 20;
  doc.setTextColor(35, 39, 43);
  doc.setFontSize(16);
  doc.text(chantier.nom || 'Chantier', M, y);
  y += 6;
  doc.setFontSize(10); doc.setTextColor(90);
  const sous = [chantier.client, chantier.adresse].filter(Boolean).join(' · ');
  if (sous) { doc.text(sous, M, y); y += 5; }
  doc.text(tuileLibelle, M, y);
  y += 6;

  if (avant && apres) {
    const a = jpeg(avant), b = jpeg(apres);
    const w = (PW - 2 * M - 4) / 2;
    const h = Math.min(w * (a.h / a.w), 80);
    const wa = h * (a.w / a.h);
    doc.setFontSize(9); doc.setTextColor(35, 39, 43);
    doc.text('Avant', M, y + 3); doc.text('Après', M + w + 4, y + 3);
    doc.addImage(a.data, 'JPEG', M, y + 5, wa, h);
    doc.addImage(b.data, 'JPEG', M + w + 4, y + 5, wa, h);
    y += h + 12;
  }

  const ligne = (cols, xs, gras = false, taille = 9.5) => {
    doc.setFont('helvetica', gras ? 'bold' : 'normal');
    doc.setFontSize(taille);
    let hmax = 0;
    cols.forEach((t, i) => {
      const largeur = (xs[i + 1] ?? PW - M) - xs[i] - 2;
      const morceaux = doc.splitTextToSize(String(t), largeur);
      doc.text(morceaux, xs[i], y);
      hmax = Math.max(hmax, morceaux.length);
    });
    y += 4.6 * hmax + 1;
    if (y > 280) { doc.addPage(); y = M; }
  };

  doc.setTextColor(35, 39, 43);
  doc.setFontSize(12); doc.setFont('helvetica', 'bold');
  doc.text('Pans de toiture', M, y); y += 6;
  const xp = [M, 70, 100, 125, 150];
  ligne(['Pan', 'Surface', 'Rangées', 'Tuiles', 'Liteaux'], xp, true);
  for (const p of resultat.pans) {
    ligne([p.nom, `${nombreFr(p.surface)} m²`, p.rangs, p.tuilesBrut, `${nombreFr(p.liteauxMl)} ml`], xp);
  }
  ligne(['Total', `${nombreFr(resultat.surface)} m²`, resultat.rangs, resultat.tuilesBrut, ''], xp, true);
  y += 4;

  doc.setFontSize(12); doc.setFont('helvetica', 'bold');
  doc.text('Liste des matériaux', M, y); y += 6;
  const xm = [M, 112, 132];
  ligne(['Désignation', 'Quantité', 'Détail'], xm, true);
  doc.setDrawColor(220);
  for (const l of resultat.lignes) {
    doc.line(M, y - 4, PW - M, y - 4);
    ligne([l.designation, `${nombreFr(l.quantite)} ${l.unite}`, l.detail], xm);
  }
  y += 4;
  doc.setFontSize(8); doc.setTextColor(120); doc.setFont('helvetica', 'normal');
  doc.text(doc.splitTextToSize(
    "Quantités indicatives, calculées à partir des dimensions saisies et des fiches fabricant. À vérifier avant commande. Image « après » : simulation non contractuelle.",
    PW - 2 * M), M, Math.min(y, 285));
  return doc.output('blob');
}

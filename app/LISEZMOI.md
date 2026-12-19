# AvanToit — appli de chantier

Appli web pour téléphone, sans compte et sans serveur : tout tourne dans le navigateur et reste sur le téléphone.

1. **Photo** du toit (appareil photo ou galerie).
2. **Pans** : le couvreur place les coins de chaque pan (rectangle, trapèze ou croupe), saisit largeur et rampant, et entoure les zones à garder (lucarnes, cheminées).
3. **Tuile** : choix du coloris, rendu avant/après avec un curseur. La vraie tuile (photo fabricant) est posée à l'échelle par homographie, avec la lumière de la photo d'origine. Pas d'IA générative.
4. **Métré** : rangées, tuiles, accessoires, liteaux, contre-liteaux, chevrons, écran. Code classique (`js/calc.js`). Valeurs des fiches Terreal et Koramic (`js/catalog.js`), toutes modifiables dans l'appli.
5. **Export** : PDF (photos avant/après + liste), CSV (séparateur `;`, pour tableur et Invoice Simple), copie de la liste.

## Lancer en local

```bash
cd app && python3 -m http.server 8080
# puis http://localhost:8080
```

## Fichiers

- `js/render.js` : rendu (pose des tuiles, mipmaps, report de lumière)
- `js/geom.js` : homographies
- `js/calc.js` : calcul des quantités
- `js/catalog.js` : catalogue et règles par défaut
- `js/store.js` : sauvegarde locale (IndexedDB)
- `js/export.js` : PDF (jsPDF, `vendor/`) et CSV
- `textures/` : rangs de tuiles extraits des photos fabricant par `prototype/rendu/prep_texture.py` (sources dans `prototype/rendu/SOURCES_TEXTURES.md`). Autorisation du fabricant à demander avant diffusion commerciale.
- `sw.js` : fonctionne hors réseau après la première ouverture.

## Mise en ligne

`.github/workflows/pages.yml` publie `app/` sur GitHub Pages à chaque fusion dans `main`.

## Détection automatique du toit

`js/detection.js` et `js/detection-worker.js` : le modèle SlimSAM (`modele/slimsam/`, licence Apache 2.0, Xenova/slimsam-77-uniform sur Hugging Face) tourne sur le téléphone avec onnxruntime-web (`vendor/ort/`, licence MIT). À l'ouverture d'une photo, l'appli essaie plusieurs points dans le haut de l'image et garde le contour qui ressemble le plus à une face de toit (pas le ciel, pas la maison entière). Le couvreur peut toucher une autre face, changer de contour ou enlever une lucarne d'un toucher. Les 4 coins sont tirés du contour (enveloppe convexe réduite à 4 points).

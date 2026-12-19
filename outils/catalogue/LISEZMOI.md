Scripts qui ont servi à construire le grand catalogue (lancés dans un dossier de travail, chemins à adapter) :

1. `scrape.py` : liste du moteur de recherche toiture wienerberger.fr et fiches produits (caractéristiques, accessoires, photo).
2. `modeles.py` : regroupe les coloris par modèle et lit les valeurs de calcul.
3. `dl.py` : télécharge la photo de toiture de chaque coloris.
4. `run_tex.py` + `prep2.py` : redresse la photo, repère rangs et joints, contrôle le rapport largeur / pureau avec la fiche.
5. `build_cat.py` : écrit `app/textures/*` et `app/js/catalogue-wb.js` (avec la liste des photos refusées ou recolorées).

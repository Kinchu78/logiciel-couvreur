# Apprendre à l'appli à reconnaître un toit

SlimSAM (le modèle de l'appli) sait découper une photo en morceaux, mais ne sait pas dire lequel est un toit. On lui
ajoute une petite tête (`app/modele/slimsam/tete_toit.onnx`, environ 220 Ko) qui rend une carte : pour chaque endroit
de la photo, la chance que ce soit du toit. Elle se sert des mesures que SlimSAM calcule déjà : presque rien à
calculer en plus sur le téléphone.

## Refaire l'apprentissage

```
pip install torch transformers onnx onnxruntime pyarrow pillow numpy
python encoder.py photos.parquet dossier 700 exclus.txt   # passe les photos dans l'encodeur de l'appli
python etiqueter.py dossier                               # un grand modèle dessine les toits (3 s par photo)
python entrainer.py dossier tete.pt                       # apprend la petite tête, donne sa note
python gros_plans.py photos.parquet dossier dossier/essai.txt  # photos recadrées sur le toit
python entrainer.py dossier tete2.pt 13 tete.pt           # deuxième tour, avec les gros plans
python exporter.py tete2.pt                               # écrit app/modele/slimsam/tete_toit.onnx
```

`exclus.txt` contient les numéros des photos du banc d'essai : elles ne servent jamais à apprendre.

Après un nouvel apprentissage, repasser le banc d'essai (`outils/banc`) avant de mettre en ligne, et monter `VERSION`
dans `app/sw.js`.

## D'où viennent les données

- Photos : des façades de maisons du jeu public `BRAZOWSKI/Belgium_Houses_2026` (Hugging Face), qui n'indique pas de
  licence. Elles servent seulement à apprendre. Aucune photo n'est dans ce dépôt, ni dans l'appli : il n'en reste que
  les 55 805 nombres de la petite tête.
- Étiquettes : Mask2Former (`facebook/mask2former-swin-base-coco-panoptic`), classe « roof ». Le code est sous licence
  MIT (avec une partie Apache 2.0) ; la page du modèle indique « other » pour les poids. Il n'est pas dans l'appli.
- Aucune photo de chantier ou de client n'a servi.

# Reconnaître chaque partie de la maison (`parties/`)

Depuis la v21, l'appli ne cherche plus seulement « toit ou pas toit » : une deuxième petite tête
(`app/modele/profondeur/tete_parties.onnx`, environ 1 Mo) dit pour chaque endroit s'il s'agit de tuiles, d'une cheminée, d'un
objet posé sur le toit (fenêtre de toit, panneau solaire), d'un mur, du ciel, d'un arbre ou d'une gouttière. Elle se sert des
mesures internes de Depth Anything V2 Small, que l'appli calcule de toute façon pour connaître les pentes.

```
pip install torch transformers onnx onnxruntime scipy pillow numpy
cd parties
python etiqueter.py photos          # trois grands modèles dessinent les parties de chaque photo (environ 40 s par photo)
python mesures.py mesures photos    # passe les photos et des gros plans dans le modèle de profondeur de l'appli
python entrainer.py mesures tete.pt 9            # apprend la tête, note les photos mises de côté après chaque tour
python entrainer.py mesures tete2.pt 7 tete.pt   # tour de plus, en partant de la tête précédente
python exporter.py tete2.pt         # écrit app/modele/profondeur/tete_parties.onnx
```

- Photos : environ 210 façades du même jeu public belge, pour l'apprentissage seulement. Ni les photos du banc d'essai, ni aucune
  photo de chantier ou de client n'ont servi. Aucune photo n'est dans ce dépôt.
- Étiquettes : Mask2Former (toit, mur, ciel, arbres), Grounding DINO (`IDEA-Research/grounding-dino-base`, Apache 2.0) pour trouver
  cheminées, fenêtres de toit, panneaux, lucarnes et gouttières, SAM 2.1 (`facebook/sam2.1-hiera-small`, Apache 2.0) pour leur
  contour exact. Aucun de ces trois modèles n'est dans l'appli.
- L'apprentissage montre plus souvent les lucarnes et les souches : un pignon en brique de la couleur des tuiles est le plus difficile.

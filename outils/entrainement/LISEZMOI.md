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

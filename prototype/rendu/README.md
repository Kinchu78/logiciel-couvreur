# Prototype : rendu avant/après d'une toiture

Remplace la couverture d'une photo de toit par une tuile réelle du catalogue, sans IA générative :

1. **Texture** : `prep_texture.py` redresse la photo fabricant d'un toit posé, découpe les rangs et repère les joints.
2. **Pose** : `render.py` place les rangs de tuiles sur chaque pan par homographie (4 coins du pan), à l'échelle de la fiche technique (largeur utile, pureau).
3. **Lumière** : la luminance basse fréquence de la photo d'origine est reportée sur la nouvelle couverture (ombres des lucarnes, dégradés).
4. **Premier plan** : les zones exclues (lucarnes, ventilations) et les éléments clairs devant le toit (échafaudage) sont conservés.

Les contours et coins des pans sont aujourd'hui saisis à la main dans le fichier de configuration. Dans le produit, le couvreur les placera en quelques clics.

## Utilisation

```bash
pip install -r requirements.txt
# textures/ : photo fabricant (non versionnée)
python3 prep_texture.py textures/FR_MKT_PHO_PSH_TEX_TRL_1PO_Pommard_Sable_Bourgogne_001.jpg tuiles/pommard.npz
# photos/ : photo du toit (non versionnée)
mkdir -p sorties && python3 render.py exemples/pavillon_pommard.json
```

## Limites connues

- Exposition et saturation réglées à la main par photo.
- Faîtage dessiné de façon simplifiée.
- Détection de l'échafaudage par couleur : marche sur un toit sombre, pas sur un toit en cours de liteaunage.
- Seule la Pommard Sablé Bourgogne a une photo de texture pour l'instant.

Les photos de chantiers et les visuels fabricants ne sont pas versionnés (données clients, droits d'image).
